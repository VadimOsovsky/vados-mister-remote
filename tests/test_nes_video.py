"""Run with python3 tests/test_nes_video.py on Linux (MiSTer uses fcntl)."""

import http.client
import importlib.util
import json
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch


spec = importlib.util.spec_from_file_location(
    "spa", Path(__file__).resolve().parents[1] / "scripts" / "spa-server.py")
spa = importlib.util.module_from_spec(spec)
spec.loader.exec_module(spa)


class VideoTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name) / "NES.CFG"
        self.backup = self.path.with_suffix(".CFG.playroom.bak")
        config = patch.object(spa, "NES_CONFIG", self.path)
        config.start()
        self.addCleanup(config.stop)
        self.original = bytes(range(10)) + b"\xfd" + bytes(range(11, 16))
        self.path.write_bytes(self.original)
        server = spa.http.server.ThreadingHTTPServer(("127.0.0.1", 0), spa.SPAHandler)
        self.address = server.server_address
        threading.Thread(target=server.serve_forever, args=(0.02,), daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)

    def request(self, method="GET", body=None, status=200, **headers):
        conn = http.client.HTTPConnection(*self.address, timeout=5)
        self.addCleanup(conn.close)
        headers.setdefault("Origin", "http://%s:%s" % self.address)
        headers.setdefault("Content-Type", "application/json")
        conn.request(method, "/api/playroom/nes-video", json.dumps(body), headers)
        response = conn.getresponse()
        self.assertEqual(response.status, status)
        self.assertEqual(response.getheader("Cache-Control"), "no-store")
        if status == 200:
            return json.load(response)["mode"]

    def test_premium_read_and_explicit_writes(self):
        self.assertEqual(self.request(), "av")
        self.assertEqual(self.path.read_bytes(), self.original)
        self.assertFalse(self.backup.exists())
        for mode, value in (("av", 0xfb), ("rgb", 0xf9), ("av", 0xfb)):
            self.assertEqual(self.request("PUT", {"mode": mode}), mode)
            self.assertEqual(self.request(), mode)
            self.assertEqual(self.path.read_bytes(), self.original[:10] + bytes([value]) + self.original[11:])
            self.assertEqual(self.backup.read_bytes(), self.original)

    def test_pages_and_noop(self):
        self.request("OPTIONS", status=204, Origin=spa.PAGES_ORIGIN,
                     **{"Access-Control-Request-Method": "PUT"})
        self.path.write_bytes(bytes(16))
        self.assertEqual(self.request("PUT", {"mode": "rgb"}, Origin=spa.PAGES_ORIGIN), "rgb")
        self.assertFalse(self.backup.exists())

    def test_invalid_requests(self):
        for body in ({"mode": "rf"}, {"mode": []}, {}, {"mode": "av", "path": "other"}, "rgb"):
            self.request("PUT", body, 400)
        self.request("PUT", {"mode": "rgb"}, 403, Origin="https://invalid.example")
        self.request("PUT", {"mode": "rgb"}, 415, **{"Content-Type": "text/plain"})
        self.assertEqual(self.path.read_bytes(), self.original)
        self.assertFalse(self.backup.exists())

    def test_invalid_files(self):
        self.path.unlink()
        self.request("PUT", {"mode": "av"}, 503)
        self.assertFalse(self.path.exists())
        for size in (0, 15, 17):
            self.path.write_bytes(bytes(size))
            self.request(status=503)
            self.request("PUT", {"mode": "av"}, 503)
            self.assertEqual(self.path.read_bytes(), bytes(size))
        self.assertFalse(self.backup.exists())

    def test_concurrent_external_save(self):
        with patch.object(spa, "read_nes_config", side_effect=[self.original, bytes(16)]):
            self.request("PUT", {"mode": "rgb"}, 503)
        self.assertEqual(self.path.read_bytes(), self.original)
        self.assertEqual(set(self.path.parent.iterdir()), {self.path, self.backup})

    def test_detect_failed_replace(self):
        self.backup.write_bytes(self.original)
        with patch.object(spa.os, "replace"):
            self.request("PUT", {"mode": "rgb"}, 503)
        self.assertEqual(self.path.read_bytes(), self.original)


if __name__ == "__main__":
    unittest.main()
