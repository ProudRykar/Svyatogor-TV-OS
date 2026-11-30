#!/usr/bin/env python3
"""Stage 0 companion service tests. No VK request and no external dependency."""

import importlib.util
import json
import os
import sys
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO_ROOT / "companion" / "vk_music_companion.py"

spec = importlib.util.spec_from_file_location("vk_music_companion", str(MODULE_PATH))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class CompanionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = module.ThreadingHTTPServer(("127.0.0.1", 0),
                                                module.CompanionHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.base = "http://127.0.0.1:%d" % cls.server.server_address[1]

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def request(self, path, method="GET", headers=None, expect_error=False):
        req = urllib.request.Request(self.base + path, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=5) as response:
                return response.status, dict(response.headers.items()), response.read()
        except urllib.error.HTTPError as error:
            if not expect_error:
                error.close()
                raise
            payload = error.read()
            error.close()
            return error.code, dict(error.headers.items()), payload

    def test_health_is_stage0_without_vk_request(self):
        status, headers, body = self.request("/api/health")
        payload = json.loads(body.decode("utf-8"))
        self.assertEqual(status, 200)
        self.assertTrue(payload["ok"])
        self.assertEqual(payload["stage"], "0")
        self.assertEqual(payload["catalog"], "UNSUPPORTED")
        self.assertEqual(payload["auth"], "NOT_IMPLEMENTED")
        self.assertFalse(payload["vkRequestSent"])
        self.assertEqual(headers.get("Vary"), "Origin")

    def test_auth_and_music_endpoints_are_explicitly_unsupported(self):
        status, _headers, body = self.request("/api/auth/status")
        payload = json.loads(body.decode("utf-8"))
        self.assertEqual(status, 200)
        self.assertFalse(payload["authenticated"])
        self.assertEqual(payload["status"], "NOT_IMPLEMENTED")
        self.assertFalse(payload["vkRequestSent"])

        for path, method in (
            ("/api/auth/login", "GET"),
            ("/api/auth/callback?code=secret-value", "GET"),
            ("/api/auth/logout", "POST"),
            ("/api/music/search?q=test", "GET"),
            ("/api/music/library", "GET"),
        ):
            status, _headers, body = self.request(path, method=method, expect_error=True)
            payload = json.loads(body.decode("utf-8"))
            self.assertEqual(status, 501, path)
            self.assertFalse(payload["ok"])
            self.assertFalse(payload["vkRequestSent"])
            self.assertIn(payload["code"],
                          ("AUTH_NOT_IMPLEMENTED", "CATALOG_UNAVAILABLE"))

    def test_disallowed_origin_is_rejected(self):
        status, _headers, body = self.request(
            "/api/health", headers={"Origin": "http://evil.example"}, expect_error=True)
        payload = json.loads(body.decode("utf-8"))
        self.assertEqual(status, 403)
        self.assertEqual(payload["code"], "ORIGIN_NOT_ALLOWED")

    def test_allowed_origin_is_echoed(self):
        status, headers, _body = self.request(
            "/api/health", headers={"Origin": "null"})
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("Access-Control-Allow-Origin"), "null")

    def test_audio_get_has_inline_headers(self):
        status, headers, body = self.request("/audio/tone-wav.wav")
        self.assertEqual(status, 200)
        self.assertEqual(headers.get("Content-Type"), "audio/wav")
        self.assertEqual(headers.get("Accept-Ranges"), "bytes")
        self.assertTrue(body.startswith(b"RIFF"))

    def test_audio_range_returns_206_with_content_range(self):
        status, headers, body = self.request(
            "/audio/tone-mp3.mp3", headers={"Range": "bytes=0-1023"})
        self.assertEqual(status, 206)
        self.assertEqual(len(body), 1024)
        self.assertTrue(headers.get("Content-Range", "").startswith("bytes 0-1023/"))

    def test_unknown_audio_and_path_are_not_found(self):
        for path in ("/audio/unknown.mp3", "/no-such-endpoint"):
            status, _headers, _body = self.request(path, expect_error=True)
            self.assertEqual(status, 404)


if __name__ == "__main__":
    unittest.main(verbosity=2)
