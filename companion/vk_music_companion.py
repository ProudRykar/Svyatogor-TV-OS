#!/usr/bin/env python3
"""
Svyatogor VK Music Companion Service - Stage 0 feasibility service.

This service is deliberately small and honest. It does NOT contact VK, does NOT
store tokens, does NOT expose a music library, and does NOT return simulated
catalog data. Official VK API audio methods are not available to a third-party
client on this target, so the music endpoints return explicit 501 responses.

What it does provide is a local, read-only transport for Stage 0 checks:

  * GET  /api/health          - service reachability and stage status
  * GET  /api/auth/status     - explicit NOT_IMPLEMENTED
  * GET  /api/auth/login      - explicit 501, no redirect and no code exchange
  * GET  /api/auth/callback   - explicit 501, no code is read or logged
  * POST /api/auth/logout     - explicit 501
  * GET  /api/music/*         - explicit 501 CATALOG_UNAVAILABLE
  * GET  /audio/<file>        - locally generated, rights-cleared test tones
                                with single-range support for streaming checks
  * OPTIONS any path          - CORS preflight

Only Python's standard library is used. Run from the repository root:

    python3 companion/vk_music_companion.py

Bind to the LAN only when the TV needs to reach the service:

    VK_MUSIC_HOST=0.0.0.0 python3 companion/vk_music_companion.py
"""

import os
import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_AUDIO_DIR = REPO_ROOT / "tv" / "shell" / "orsay" / "assets" / "audio"

AUDIO_FILES = {
    "tone-wav.wav": "audio/wav",
    "tone-mp3.mp3": "audio/mpeg",
    "tone-aac.m4a": "audio/mp4",
}

DEFAULT_ORIGINS = [
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:8765",
    "http://127.0.0.1:8765",
    # Orsay widgets can report a file: origin as the literal string "null".
    # It is opt-in through the default list so a TV widget can reach the
    # service, but it can be removed with VK_MUSIC_ALLOWED_ORIGINS.
    "null",
]

RANGE_RE = re.compile(r"^bytes=(\d*)-(\d*)$")


def audio_dir():
    configured = os.environ.get("VK_MUSIC_AUDIO_DIR")
    return Path(configured).resolve() if configured else DEFAULT_AUDIO_DIR.resolve()


def allowed_origins():
    configured = os.environ.get("VK_MUSIC_ALLOWED_ORIGINS")
    if configured is None:
        return set(DEFAULT_ORIGINS)
    return set(item.strip() for item in configured.split(",") if item.strip())


class CompanionHandler(BaseHTTPRequestHandler):
    """Read-only HTTP handler with explicit Stage 0 limitations."""

    server_version = "SvyatogorVKMusicStage0/1"
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        # BaseHTTPRequestHandler logs the full request target, which could
        # contain an OAuth code. All request logging is done in _record().
        return

    def _record(self, status):
        path = urlsplit(getattr(self, "path", "")).path
        sys.stdout.write("%s %s -> %s\n" % (self.command, path, status))
        sys.stdout.flush()

    def _origin(self):
        origin = self.headers.get("Origin")
        if origin is None:
            return True, None
        if origin in allowed_origins():
            return True, origin
        return False, None

    def _headers(self, status, content_type=None, length=None,
                 extra=None, origin=None):
        self.send_response(status)
        self.send_header("Cache-Control", "no-store")
        self.send_header("Vary", "Origin")
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
        if content_type:
            self.send_header("Content-Type", content_type)
        if length is not None:
            self.send_header("Content-Length", str(length))
        if extra:
            for key, value in extra:
                self.send_header(key, value)
        self.end_headers()

    def _json(self, status, payload, origin=None):
        import json

        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._headers(status, "application/json; charset=utf-8",
                      len(body), origin=origin)
        if self.command != "HEAD":
            self.wfile.write(body)
        self._record(status)

    def _unsupported(self, code, message, origin=None):
        self._json(501, {
            "ok": False,
            "code": code,
            "message": message,
            "stage": "0",
            "vkRequestSent": False
        }, origin=origin)

    def _route(self):
        permitted, origin = self._origin()
        if not permitted:
            self._json(403, {
                "ok": False,
                "code": "ORIGIN_NOT_ALLOWED",
                "message": "Origin is not in VK_MUSIC_ALLOWED_ORIGINS"
            }, origin=None)
            return

        parsed = urlsplit(self.path)
        path = parsed.path
        method = self.command

        if method == "OPTIONS":
            self._headers(204, extra=[
                ("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS"),
                ("Access-Control-Allow-Headers", "Content-Type, Range"),
                ("Access-Control-Max-Age", "600")
            ], origin=origin)
            self._record(204)
            return

        if path == "/api/health" and method in ("GET", "HEAD"):
            self._json(200, {
                "ok": True,
                "service": "svyatogor-vk-music-companion",
                "stage": "0",
                "vkRequestSent": False,
                "catalog": "UNSUPPORTED",
                "auth": "NOT_IMPLEMENTED",
                "audioProbe": "READY"
            }, origin=origin)
            return

        if path == "/api/auth/status" and method in ("GET", "HEAD"):
            self._json(200, {
                "ok": False,
                "status": "NOT_IMPLEMENTED",
                "authenticated": False,
                "stage": "0",
                "vkRequestSent": False,
                "reason": "No legal VK music catalog API for a third-party client"
            }, origin=origin)
            return

        if path in ("/api/auth/login", "/api/auth/callback") and method in ("GET", "HEAD"):
            self._unsupported("AUTH_NOT_IMPLEMENTED",
                              "Stage 0 does not implement VK ID authorization", origin)
            return

        if path == "/api/auth/logout" and method == "POST":
            self._unsupported("AUTH_NOT_IMPLEMENTED",
                              "No session or token is stored by this service", origin)
            return

        if path.startswith("/api/music/") and method in ("GET", "HEAD"):
            self._unsupported("CATALOG_UNAVAILABLE",
                              "Official VK API audio methods are not available "
                              "to this third-party client", origin)
            return

        if path.startswith("/audio/") and method in ("GET", "HEAD"):
            self._audio(path[len("/audio/"):], origin)
            return

        if path == "/" and method in ("GET", "HEAD"):
            self._json(200, {
                "ok": True,
                "service": "svyatogor-vk-music-companion",
                "stage": "0",
                "endpoints": ["/api/health", "/api/auth/status", "/api/music/*",
                              "/audio/tone-wav.wav", "/audio/tone-mp3.mp3",
                              "/audio/tone-aac.m4a"]
            }, origin=origin)
            return

        self._json(404, {"ok": False, "code": "NOT_FOUND"}, origin=origin)

    def _audio(self, name, origin):
        if name not in AUDIO_FILES:
            self._json(404, {"ok": False, "code": "AUDIO_NOT_FOUND"}, origin=origin)
            return

        full = audio_dir() / name
        try:
            size = full.stat().st_size
        except OSError:
            self._json(404, {"ok": False, "code": "AUDIO_NOT_FOUND"}, origin=origin)
            return

        content_type = AUDIO_FILES[name]
        extra = [
            ("Accept-Ranges", "bytes"),
            ("Content-Disposition", 'inline; filename="%s"' % name)
        ]
        start = 0
        end = size - 1
        status = 200

        range_header = self.headers.get("Range")
        if range_header:
            match = RANGE_RE.match(range_header.strip())
            if not match or (not match.group(1) and not match.group(2)):
                extra.append(("Content-Range", "bytes */%d" % size))
                self._headers(416, content_type, 0, extra, origin)
                self._record(416)
                return
            if match.group(1):
                start = int(match.group(1))
            else:
                suffix = int(match.group(2))
                start = max(0, size - suffix)
            if match.group(2) and match.group(1):
                end = int(match.group(2))
            if start >= size or end < start:
                extra.append(("Content-Range", "bytes */%d" % size))
                self._headers(416, content_type, 0, extra, origin)
                self._record(416)
                return
            end = min(end, size - 1)
            status = 206
            extra.append(("Content-Range", "bytes %d-%d/%d" % (start, end, size)))

        length = end - start + 1
        self._headers(status, content_type, length, extra, origin)
        if self.command != "HEAD" and length > 0:
            try:
                with open(str(full), "rb") as handle:
                    handle.seek(start)
                    remaining = length
                    while remaining > 0:
                        chunk = handle.read(min(65536, remaining))
                        if not chunk:
                            break
                        self.wfile.write(chunk)
                        remaining -= len(chunk)
            except (OSError, BrokenPipeError):
                self._record("CLIENT_DISCONNECT")
                return
        self._record(status)

    def do_GET(self):
        self._route()

    def do_HEAD(self):
        self._route()

    def do_POST(self):
        self._route()

    def do_OPTIONS(self):
        self._route()


def main():
    host = os.environ.get("VK_MUSIC_HOST", "127.0.0.1")
    try:
        port = int(os.environ.get("VK_MUSIC_PORT", "8765"))
    except ValueError:
        port = 8765

    server = ThreadingHTTPServer((host, port), CompanionHandler)
    sys.stdout.write(
        "Svyatogor VK Music companion (Stage 0) listening on %s:%d\n" % (host, port))
    sys.stdout.write("Audio dir: %s\n" % audio_dir())
    sys.stdout.write("Allowed origins: %s\n" % ", ".join(sorted(allowed_origins())))
    sys.stdout.write("No VK request, token or catalog data is available.\n")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.server_close()
        sys.stdout.write("Stopped.\n")


if __name__ == "__main__":
    main()
