#!/usr/bin/env python3
"""Local HTTP tests for the Svyatogor TV Debug Collector.

These are PC-only tests with a real loopback HTTP server and a temporary data
directory. They prove receiver behaviour, not Samsung Orsay compatibility.
"""

import concurrent.futures
import importlib.util
import json
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
COLLECTOR_PATH = REPO_ROOT / "debug" / "svyatogor_debug_collector.py"
spec = importlib.util.spec_from_file_location("svyatogor_debug_collector", COLLECTOR_PATH)
collector_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(collector_module)


def event(session="PAD-20261129-224500-000001", sequence=1,
          category="PLAYER_API_DISCOVERY", name="GLOBAL_INSPECTION",
          level="INFO", payload=None):
    return {
        "session_id": session,
        "sequence": sequence,
        "timestamp_tv": "2026-11-29T22:45:00",
        "category": category,
        "event": name,
        "level": level,
        "payload": payload if payload is not None else {"source": "FileSystem",
                                                        "typeof": "object"},
    }


class CollectorHTTPTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self.temp.name) / "sessions"
        self.collector = collector_module.DebugCollector(str(self.data_dir))
        self.server = collector_module.ThreadingHTTPServer(
            ("127.0.0.1", 0), collector_module.CollectorHandler)
        self.server.collector = self.collector
        self.thread = threading.Thread(target=self.server.serve_forever,
                                       kwargs={"poll_interval": 0.05})
        self.thread.daemon = True
        self.thread.start()
        self.base = "http://127.0.0.1:%d" % self.server.server_address[1]

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.temp.cleanup()

    def post(self, path, body, headers=None, raw=None):
        data = raw if raw is not None else json.dumps(body).encode("utf-8")
        request = urllib.request.Request(self.base + path, data=data, method="POST",
                                         headers=headers or {})
        request.add_header("Content-Type", "application/json; charset=utf-8")
        try:
            with urllib.request.urlopen(request, timeout=5) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as http_error:
            try:
                return http_error.code, json.loads(http_error.read().decode("utf-8"))
            finally:
                http_error.close()

    def get(self, path):
        with urllib.request.urlopen(self.base + path, timeout=5) as response:
            return response.status, json.loads(response.read().decode("utf-8"))

    def lines(self, session, name="events.jsonl"):
        return [json.loads(line) for line in
                (self.data_dir / session / name).read_text(encoding="utf-8").splitlines()
                if line.strip()]

    def test_valid_event_is_appended_with_receiver_time(self):
        status, result = self.post("/api/events", event())
        self.assertEqual(status, 200)
        self.assertEqual(result["accepted"], 1)
        records = self.lines("PAD-20261129-224500-000001")
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["timestamp_tv"], "2026-11-29T22:45:00")
        self.assertTrue(records[0]["received_at_pc"])
        self.assertEqual(records[0]["sequence"], 1)

    def test_invalid_json_is_rejected_and_logged(self):
        status, result = self.post("/api/events", None, raw=b"{not json")
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "INVALID_JSON")
        errors = (self.data_dir / "errors.log").read_text(encoding="utf-8")
        self.assertIn("INVALID_JSON", errors)

    def test_invalid_structure_is_rejected(self):
        payload = event()
        payload["session_id"] = "../escape"
        status, result = self.post("/api/events", payload)
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "INVALID_SESSION_ID")
        self.assertFalse((self.data_dir / "events.jsonl").exists())

    def test_new_session_creates_metadata_without_overwriting(self):
        self.post("/api/events", event(sequence=1))
        first = (self.data_dir / "PAD-20261129-224500-000001" /
                 "metadata.json").read_text(encoding="utf-8")
        self.post("/api/events", event(session="PAD-20261129-224600-000002", sequence=1))
        self.assertEqual(
            (self.data_dir / "PAD-20261129-224500-000001" /
             "metadata.json").read_text(encoding="utf-8"), first)
        self.assertTrue((self.data_dir / "PAD-20261129-224600-000002" /
                         "metadata.json").is_file())

    def test_sequence_and_payload_order_are_preserved(self):
        for sequence in (0, 1, 2):
            self.post("/api/events", event(sequence=sequence,
                                           name="ACTION_%d" % sequence))
        records = self.lines("PAD-20261129-224500-000001")
        self.assertEqual([record["sequence"] for record in records], [0, 1, 2])
        self.assertEqual([record["event"] for record in records],
                         ["ACTION_0", "ACTION_1", "ACTION_2"])

    def test_report_is_stored_once(self):
        self.post("/api/events", event())
        report = {"session_id": "PAD-20261129-224500-000001",
                  "report": {"status": "CONFIRMED_ON_TV", "actions": 11}}
        status, result = self.post("/api/report", report)
        self.assertEqual(status, 200)
        self.assertTrue(result["stored"])
        stored = (self.data_dir / "PAD-20261129-224500-000001" /
                  "report.json").read_text(encoding="utf-8")
        status, result = self.post("/api/report", report)
        self.assertEqual(status, 409)
        self.assertEqual(result["error"], "REPORT_EXISTS")
        self.assertEqual(
            (self.data_dir / "PAD-20261129-224500-000001" /
             "report.json").read_text(encoding="utf-8"), stored)

    def test_duplicate_sequence_is_not_appended(self):
        self.post("/api/events", event())
        status, result = self.post("/api/events", event())
        self.assertEqual(status, 200)
        self.assertEqual(result["duplicates"], 1)
        self.assertEqual(len(self.lines("PAD-20261129-224500-000001")), 1)

    def test_batch_is_supported_and_bounded(self):
        batch = {"events": [event(sequence=1), event(sequence=2)]}
        status, result = self.post("/api/events", batch)
        self.assertEqual(status, 200)
        self.assertEqual(result["accepted"], 2)
        status, _ = self.post("/api/events",
                              {"events": [event(sequence=i) for i in range(65)]})
        self.assertEqual(status, 400)

    def test_oversized_body_is_rejected(self):
        self.collector.max_body = 64
        status, result = self.post("/api/events", event())
        self.assertEqual(status, 413)
        self.assertEqual(result["error"], "BODY_TOO_LARGE")

    def test_multiple_sessions_are_isolated(self):
        def send(index):
            return self.post("/api/events",
                             event(session="PAD-20261129-224500-%06d" % index,
                                   sequence=index))

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(send, (1, 2)))
        self.assertEqual([response[0] for response in responses], [200, 200])
        status, health = self.get("/api/health")
        self.assertEqual(status, 200)
        self.assertEqual(health["active_sessions"], 2)
        self.assertEqual(health["events_accepted"], 2)
        self.assertEqual(len(self.lines("PAD-20261129-224500-000001")), 1)
        self.assertEqual(len(self.lines("PAD-20261129-224500-000002")), 1)

    def test_token_is_required_and_never_logged(self):
        self.server.collector = collector_module.DebugCollector(
            str(self.data_dir), token="LOCAL_SECRET_123")
        status, result = self.post("/api/events", event())
        self.assertEqual(status, 401)
        self.assertEqual(result["error"], "TOKEN_REQUIRED")
        status, result = self.post("/api/events", event(),
                                   headers={collector_module.TOKEN_HEADER:
                                            "LOCAL_SECRET_123"})
        self.assertEqual(status, 200)
        status, health = self.get("/api/health")
        self.assertTrue(health["token_required"])
        errors = (self.data_dir / "errors.log").read_text(encoding="utf-8")
        self.assertIn("TOKEN_REQUIRED", errors)
        self.assertNotIn("LOCAL_SECRET_123", errors)

    def test_unknown_path_and_command_endpoint_are_absent(self):
        for path in ("/api/execute", "/api/command", "/api/run", "/etc/passwd"):
            status, result = self.post(path, event())
            self.assertEqual(status, 404, path)
            self.assertEqual(result["error"], "NOT_FOUND")


if __name__ == "__main__":
    unittest.main()
