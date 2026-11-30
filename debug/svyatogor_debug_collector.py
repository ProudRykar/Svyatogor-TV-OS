#!/usr/bin/env python3
"""
Svyatogor TV Debug Collector - one-way TV -> PC diagnostic transport.

This service only receives diagnostic events and final reports from an Orsay
widget. It never sends commands to the TV, never executes received data and
never writes to a path supplied by the caller. Session directories and file
names are generated here from a strictly validated session ID.

Endpoints:

    POST /api/events   one event object, or {"events": [event, ...]} batch
    POST /api/report   {"session_id": "...", "report": {...}}
    GET  /api/health   service counters and configuration summary
    GET  /api/sessions list of known session IDs
    GET  /api/sessions/<session-id>/events?limit=20
    OPTIONS any path   CORS preflight for an Orsay widget (origin "null")

Security defaults: bind to loopback, require a token when binding to a LAN
address, reject unknown origins and oversized requests, redact the token from
all logs. There is deliberately no command, script or arbitrary-file endpoint.

Python standard library only. Run from the repository root:

    python3 debug/svyatogor_debug_collector.py
    SVYATOGOR_DEBUG_TOKEN=... python3 debug/svyatogor_debug_collector.py --lan
"""

import argparse
import hmac
import json
import os
import re
import socket
import sys
import threading
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_DATA_DIR = REPO_ROOT / "debug" / "sessions"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8766
DEFAULT_MAX_BODY = 256 * 1024
MAX_EVENTS_PER_BATCH = 64
TOKEN_HEADER = "X-Svyatogor-Token"
SCHEMA_VERSION = 1

SESSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$")
LEVELS = frozenset(("DEBUG", "INFO", "WARN", "ERROR"))
DEFAULT_ORIGINS = frozenset((
    "null",
    "http://localhost",
    "http://127.0.0.1",
))


def now_pc():
    """Receiver timestamp in ISO-8601 form, with local UTC offset."""
    return datetime.now().astimezone().isoformat(timespec="seconds")


def lan_ip():
    """Best-effort LAN address. UDP connect chooses a route without sending."""
    probe_host = os.environ.get("SVYATOGOR_COLLECTOR_PROBE_HOST", "192.168.88.254")
    sock = None
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.connect((probe_host, 80))
        return sock.getsockname()[0]
    except (OSError, ValueError):
        try:
            return socket.gethostbyname(socket.gethostname())
        except OSError:
            return None
    finally:
        if sock is not None:
            sock.close()


def is_loopback(host):
    return host in ("127.0.0.1", "localhost", "::1", "ip6-localhost")


class CollectorError(Exception):
    """Validation failure with an explicit HTTP status and stable error code."""

    def __init__(self, status, code, message):
        Exception.__init__(self, message)
        self.status = status
        self.code = code
        self.message = message


def require_string(value, field, limit, code="INVALID_EVENT"):
    if not isinstance(value, str) or not value or len(value) > limit:
        raise CollectorError(400, code, "invalid %s" % field)
    return value


def require_int(value, field, minimum, code="INVALID_EVENT"):
    if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
        raise CollectorError(400, code, "invalid %s" % field)
    return value


class DebugCollector:
    """Validating, append-only store for TV diagnostic events and reports."""

    def __init__(self, data_dir, token=None, max_body=DEFAULT_MAX_BODY,
                 allowed_origins=None):
        self.data_dir = Path(data_dir).resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.token = token or None
        self.max_body = int(max_body)
        self.allowed_origins = set(allowed_origins or DEFAULT_ORIGINS)
        self.lock = threading.RLock()
        self.events_accepted = 0
        self.events_duplicate = 0
        self.events_failed = 0
        self.reports_accepted = 0
        self.errors_logged = 0
        self.sessions = set()
        self.seen_sequences = {}
        self.last_event = None
        self._load_existing_sessions()

    def _load_existing_sessions(self):
        """Append-only restart: never overwrite a previous session's files."""
        for child in self.data_dir.iterdir():
            if not child.is_dir() or not SESSION_RE.match(child.name):
                continue
            self.sessions.add(child.name)
            self.seen_sequences[child.name] = self._read_sequences(child)

    @staticmethod
    def _read_sequences(session_dir):
        seen = set()
        path = session_dir / "events.jsonl"
        if not path.is_file():
            return seen
        with path.open("r", encoding="utf-8") as handle:
            for line in handle:
                try:
                    record = json.loads(line)
                    seen.add(int(record["sequence"]))
                except (ValueError, KeyError, TypeError):
                    # A damaged line is reported in errors.log, not repaired.
                    continue
        return seen

    def _redact(self, text):
        value = str(text)
        if self.token:
            value = value.replace(self.token, "[redacted]")
        value = value.replace("\r", " ").replace("\n", " ")
        return value[:500]

    def write_error(self, code, detail, remote=""):
        """Append a receiver-side error without echoing any secret."""
        line = "%s code=%s remote=%s detail=%s\n" % (
            now_pc(), code, self._redact(remote or "-"), self._redact(detail))
        with self.lock:
            with (self.data_dir / "errors.log").open("a", encoding="utf-8") as handle:
                handle.write(line)
            self.errors_logged += 1
        return line

    def session_dir(self, session_id):
        return self.data_dir / session_id

    def _validate_event(self, raw):
        if not isinstance(raw, dict):
            raise CollectorError(400, "INVALID_EVENT", "event must be an object")
        session_id = require_string(raw.get("session_id"), "session_id", 64)
        if not SESSION_RE.match(session_id):
            raise CollectorError(400, "INVALID_SESSION_ID", "unsafe session ID")
        sequence = require_int(raw.get("sequence"), "sequence", 0)
        timestamp_tv = require_string(raw.get("timestamp_tv"), "timestamp_tv", 64)
        category = require_string(raw.get("category"), "category", 80)
        event = require_string(raw.get("event"), "event", 80)
        level = require_string(raw.get("level"), "level", 16)
        if level not in LEVELS:
            raise CollectorError(400, "INVALID_LEVEL", "unsupported level")
        payload = raw.get("payload", {})
        if payload is None:
            payload = {}
        if not isinstance(payload, dict):
            raise CollectorError(400, "INVALID_PAYLOAD", "payload must be an object")
        return {
            "session_id": session_id,
            "sequence": sequence,
            "timestamp_tv": timestamp_tv,
            "category": category,
            "event": event,
            "level": level,
            "payload": payload,
        }

    def ingest_events(self, body):
        """Accept one event or a bounded batch; return a compact summary."""
        if not isinstance(body, dict):
            raise CollectorError(400, "INVALID_BODY", "body must be an object")
        if "events" in body:
            raw_events = body["events"]
            if not isinstance(raw_events, list) or not raw_events or \
                    len(raw_events) > MAX_EVENTS_PER_BATCH:
                raise CollectorError(400, "INVALID_BATCH", "batch size out of range")
        else:
            raw_events = [body]

        accepted = 0
        duplicates = 0
        session_ids = []
        with self.lock:
            for raw in raw_events:
                event = self._validate_event(raw)
                session_id = event["session_id"]
                seen = self.seen_sequences.setdefault(
                    session_id, self._read_sequences(self.session_dir(session_id)))
                if event["sequence"] in seen:
                    duplicates += 1
                    self.events_duplicate += 1
                    continue
                self._ensure_session(session_id, event)
                event["received_at_pc"] = now_pc()
                with (self.session_dir(session_id) / "events.jsonl").open(
                        "a", encoding="utf-8") as handle:
                    handle.write(json.dumps(event, ensure_ascii=False,
                                            sort_keys=True) + "\n")
                seen.add(event["sequence"])
                self.sessions.add(session_id)
                self.events_accepted += 1
                accepted += 1
                self.last_event = {
                    "session_id": session_id,
                    "sequence": event["sequence"],
                    "category": event["category"],
                    "event": event["event"],
                    "level": event["level"],
                }
                if session_id not in session_ids:
                    session_ids.append(session_id)
        return {"accepted": accepted, "duplicates": duplicates,
                "session_ids": session_ids}

    def _ensure_session(self, session_id, first_event):
        directory = self.session_dir(session_id)
        directory.mkdir(parents=True, exist_ok=True)
        metadata = directory / "metadata.json"
        if not metadata.exists():
            payload = {
                "schema_version": SCHEMA_VERSION,
                "session_id": session_id,
                "created_at_pc": now_pc(),
                "first_event": {
                    "timestamp_tv": first_event["timestamp_tv"],
                    "category": first_event["category"],
                    "event": first_event["event"],
                },
                "source": "TV_DEBUG_BRIDGE",
                "direction": "TV_TO_PC_ONLY",
            }
            try:
                with metadata.open("x", encoding="utf-8") as handle:
                    json.dump(payload, handle, ensure_ascii=False, indent=2,
                              sort_keys=True)
                    handle.write("\n")
            except FileExistsError:
                pass
        for name in ("events.jsonl", "errors.log"):
            (directory / name).touch(exist_ok=True)

    def ingest_report(self, body):
        """Write a final report exactly once per session."""
        if not isinstance(body, dict):
            raise CollectorError(400, "INVALID_BODY", "body must be an object")
        session_id = require_string(body.get("session_id"), "session_id", 64,
                                    code="INVALID_SESSION_ID")
        if not SESSION_RE.match(session_id):
            raise CollectorError(400, "INVALID_SESSION_ID", "unsafe session ID")
        report = body.get("report")
        if not isinstance(report, dict):
            raise CollectorError(400, "INVALID_REPORT", "report must be an object")
        with self.lock:
            directory = self.session_dir(session_id)
            directory.mkdir(parents=True, exist_ok=True)
            target = directory / "report.json"
            if target.exists():
                raise CollectorError(409, "REPORT_EXISTS", "report already stored")
            payload = {
                "schema_version": SCHEMA_VERSION,
                "session_id": session_id,
                "received_at_pc": now_pc(),
                "report": report,
            }
            try:
                with target.open("x", encoding="utf-8") as handle:
                    json.dump(payload, handle, ensure_ascii=False, indent=2,
                              sort_keys=True)
                    handle.write("\n")
            except FileExistsError:
                raise CollectorError(409, "REPORT_EXISTS", "report already stored")
            self.sessions.add(session_id)
            self.reports_accepted += 1
        return {"session_id": session_id, "stored": True,
                "received_at_pc": payload["received_at_pc"]}

    def recent_events(self, session_id=None, limit=20):
        limit = max(1, min(int(limit), 200))
        if session_id is not None:
            if not SESSION_RE.match(str(session_id)):
                raise CollectorError(400, "INVALID_SESSION_ID", "unsafe session ID")
            directories = [self.session_dir(session_id)]
        else:
            directories = [self.session_dir(name) for name in sorted(self.sessions)]
        records = []
        for directory in directories:
            path = directory / "events.jsonl"
            if not path.is_file():
                continue
            with path.open("r", encoding="utf-8") as handle:
                for line in handle:
                    try:
                        records.append(json.loads(line))
                    except ValueError:
                        continue
        return records[-limit:]

    def snapshot(self):
        with self.lock:
            return {
                "status": "RUNNING",
                "schema_version": SCHEMA_VERSION,
                "events_accepted": self.events_accepted,
                "events_duplicate": self.events_duplicate,
                "events_failed": self.events_failed,
                "reports_accepted": self.reports_accepted,
                "errors_logged": self.errors_logged,
                "active_sessions": len(self.sessions),
                "session_ids": sorted(self.sessions),
                "last_event": self.last_event,
                "data_dir": str(self.data_dir),
                "token_required": bool(self.token),
                "max_body_bytes": self.max_body,
                "time_pc": now_pc(),
            }


class CollectorHandler(BaseHTTPRequestHandler):
    """Read-only HTTP surface with strict request validation."""

    protocol_version = "HTTP/1.1"
    server_version = "SvyatogorDebugCollector/1"

    def log_message(self, fmt, *args):
        # The base handler logs raw request targets. All logging goes through
        # _fail() so secrets and arbitrary paths can be redacted consistently.
        return

    @property
    def collector(self):
        return self.server.collector

    def _cors_origin(self):
        origin = self.headers.get("Origin")
        if not origin:
            return None, True
        if origin in self.collector.allowed_origins or origin.startswith("file:"):
            return origin, True
        return None, False

    def _send_json(self, status, payload, origin=None):
        body = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers",
                         "Content-Type, " + TOKEN_HEADER)
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _fail(self, error, origin=None):
        if isinstance(error, CollectorError):
            status, code, message = error.status, error.code, error.message
        else:
            status, code, message = 500, "INTERNAL_ERROR", "receiver error"
        self.collector.write_error(code, message, self.client_address[0])
        sys.stdout.write("[PC ERROR] %s %s\n" % (code, self._redact_message(message)))
        sys.stdout.flush()
        self._send_json(status, {"error": code, "message": self._redact_message(message)},
                        origin=origin)

    @staticmethod
    def _redact_message(message):
        return str(message).replace("\r", " ").replace("\n", " ")[:300]

    def _authorize(self):
        if not self.collector.token:
            return True
        supplied = self.headers.get(TOKEN_HEADER)
        if supplied is not None and hmac.compare_digest(str(supplied),
                                                        str(self.collector.token)):
            return True
        self.collector.write_error("TOKEN_REQUIRED", "missing or invalid access token",
                                   self.client_address[0])
        return False

    def _read_json(self):
        transfer = self.headers.get("Transfer-Encoding")
        if transfer and "chunked" in transfer.lower():
            raise CollectorError(501, "CHUNKED_UNSUPPORTED", "chunked body not supported")
        raw_length = self.headers.get("Content-Length")
        if raw_length is None:
            raise CollectorError(411, "LENGTH_REQUIRED", "Content-Length required")
        try:
            length = int(raw_length)
        except ValueError:
            raise CollectorError(400, "INVALID_LENGTH", "invalid Content-Length")
        if length <= 0 or length > self.collector.max_body:
            raise CollectorError(413, "BODY_TOO_LARGE", "request body exceeds limit")
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise CollectorError(400, "INCOMPLETE_BODY", "short request body")
        try:
            return json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            raise CollectorError(400, "INVALID_JSON", "body is not valid JSON")

    def do_OPTIONS(self):
        origin, allowed = self._cors_origin()
        if not allowed:
            self._fail(CollectorError(403, "ORIGIN_DENIED", "origin not allowed"), origin)
            return
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers",
                         "Content-Type, " + TOKEN_HEADER)
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
        self.end_headers()

    def do_GET(self):
        origin, allowed = self._cors_origin()
        if not allowed:
            self._fail(CollectorError(403, "ORIGIN_DENIED", "origin not allowed"), origin)
            return
        path = urlsplit(self.path).path
        if path == "/api/health":
            self._send_json(200, self.collector.snapshot(), origin=origin)
            return
        if path == "/api/sessions":
            self._send_json(200, {"session_ids": sorted(self.collector.sessions)},
                            origin=origin)
            return
        match = re.match(r"^/api/sessions/([^/]+)/events$", path)
        if match:
            query = parse_qs(urlsplit(self.path).query)
            try:
                limit = int(query.get("limit", ["20"])[0])
                records = self.collector.recent_events(match.group(1), limit)
            except CollectorError as error:
                self._fail(error, origin)
                return
            except (ValueError, TypeError):
                self._fail(CollectorError(400, "INVALID_LIMIT", "invalid limit"), origin)
                return
            self._send_json(200, {"events": records}, origin=origin)
            return
        if path == "/":
            self._send_json(200, {"service": "SvyatogorDebugCollector",
                                  "endpoints": ["/api/events", "/api/report",
                                                "/api/health"]}, origin=origin)
            return
        self._fail(CollectorError(404, "NOT_FOUND", "unknown path"), origin)

    def do_POST(self):
        origin, allowed = self._cors_origin()
        if not allowed:
            self._fail(CollectorError(403, "ORIGIN_DENIED", "origin not allowed"), origin)
            return
        if not self._authorize():
            self._send_json(401, {"error": "TOKEN_REQUIRED",
                                  "message": "access token required"}, origin=origin)
            return
        path = urlsplit(self.path).path
        if path not in ("/api/events", "/api/report"):
            self._fail(CollectorError(404, "NOT_FOUND", "unknown path"), origin)
            return
        try:
            body = self._read_json()
            if path == "/api/events":
                result = self.collector.ingest_events(body)
            else:
                result = self.collector.ingest_report(body)
        except CollectorError as error:
            self._fail(error, origin)
            return
        except Exception as error:  # noqa: BLE001 - one bad request must not stop the server
            self._fail(CollectorError(500, "INTERNAL_ERROR",
                                      type(error).__name__), origin)
            return
        self._send_json(200, result, origin=origin)
        if path == "/api/events" and result["accepted"]:
            last = self.collector.last_event or {}
            sys.stdout.write(
                "[PC] +%d accepted, %d duplicate; last session=%s seq=%s %s/%s\n" % (
                    result["accepted"], result["duplicates"],
                    last.get("session_id"), last.get("sequence"),
                    last.get("category"), last.get("event")))
            sys.stdout.flush()
        elif path == "/api/report":
            sys.stdout.write("[PC REPORT] session=%s\n" % result["session_id"])
            sys.stdout.flush()


def build_parser():
    parser = argparse.ArgumentParser(
        description="Svyatogor one-way TV -> PC diagnostic collector")
    parser.add_argument("command", nargs="?", default="serve",
                        choices=("serve", "events", "sessions", "lan-ip"),
                        help="serve (default), events, sessions or lan-ip")
    parser.add_argument("--host", default=None,
                        help="bind address (default 127.0.0.1; --lan uses detected LAN IP)")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--data-dir", default=str(DEFAULT_DATA_DIR))
    parser.add_argument("--token", default=None,
                        help="access token; env SVYATOGOR_DEBUG_TOKEN is also read")
    parser.add_argument("--lan", action="store_true",
                        help="bind to the detected LAN IP (token required)")
    parser.add_argument("--max-body", type=int, default=DEFAULT_MAX_BODY)
    parser.add_argument("--allowed-origin", action="append", default=[],
                        help="extra CORS origin; repeat for several origins")
    parser.add_argument("--session", default=None, help="events: limit to one session")
    parser.add_argument("--limit", type=int, default=20, help="events: last N records")
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    token = args.token or os.environ.get("SVYATOGOR_DEBUG_TOKEN") or None
    detected_ip = lan_ip() or "unknown"

    if args.command == "lan-ip":
        print(detected_ip)
        return 0

    collector = DebugCollector(
        args.data_dir, token=token, max_body=args.max_body,
        allowed_origins=set(DEFAULT_ORIGINS) | set(args.allowed_origin))

    if args.command == "sessions":
        for session_id in sorted(collector.sessions):
            print(session_id)
        return 0

    if args.command == "events":
        for record in collector.recent_events(args.session, args.limit):
            print(json.dumps(record, ensure_ascii=False, sort_keys=True))
        return 0

    host = detected_ip if args.lan else (args.host or DEFAULT_HOST)
    if host == "unknown" or not is_loopback(host) and not token:
        sys.stderr.write(
            "Refusing to bind a non-loopback address without a token.\n"
            "Set SVYATOGOR_DEBUG_TOKEN=... or pass --token ...\n")
        return 2
    if args.port < 1 or args.port > 65535:
        sys.stderr.write("Invalid port.\n")
        return 2

    try:
        server = ThreadingHTTPServer((host, args.port), CollectorHandler)
    except OSError as error:
        sys.stderr.write("Cannot bind %s:%s: %s\n" % (host, args.port, error))
        return 2
    server.collector = collector

    print("Svyatogor TV Debug Collector")
    print("LAN IP: %s" % detected_ip)
    print("Bind: %s:%s%s" % (host, args.port,
                             " (LAN)" if not is_loopback(host) else " (loopback only)"))
    print("Events: POST http://%s:%s/api/events" % (host, args.port))
    print("Report: POST http://%s:%s/api/report" % (host, args.port))
    print("Health: GET  http://%s:%s/api/health" % (host, args.port))
    print("State: RUNNING")
    print("Accepted events: %d" % collector.events_accepted)
    print("Active sessions: %d" % len(collector.sessions))
    print("Data dir: %s" % collector.data_dir)
    print("Token: %s (value never logged)" % ("required" if token else "not required"))
    print("Stop: Ctrl+C")
    sys.stdout.flush()
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
        server.server_close()
        state = collector.snapshot()
        print("Stopped. accepted=%d duplicates=%d reports=%d sessions=%d" % (
            state["events_accepted"], state["events_duplicate"],
            state["reports_accepted"], state["active_sessions"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
