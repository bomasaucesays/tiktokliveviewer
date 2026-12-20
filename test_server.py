import json
import subprocess
import tempfile
import threading
import unittest
from unittest.mock import patch
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import server


class InputTests(unittest.TestCase):
    def test_usernames_and_live_urls(self):
        for value in ("demo.123", "@demo.123", "https://www.tiktok.com/@demo.123/live?lang=nl",
                      "https://tiktok.com/@demo.123/", "www.tiktok.com/@demo.123/live"):
            self.assertEqual(server.parse_tiktok_url(value), ("https://www.tiktok.com/@demo.123/live", False))

    def test_share_links(self):
        for value in ("https://vm.tiktok.com/ZABC/", "https://www.tiktok.com/t/ZABC/"):
            self.assertTrue(server.parse_tiktok_url(value)[1])

    def test_reject_other_links(self):
        for value in ("https://example.com/@name/live", "https://tiktok.com.evil.example/@name/live",
                      "https://tiktok.com@evil.example/@name/live", "https://tiktok.com:8000/@name/live",
                      "https://www.tiktok.com/@name/video/123", "file:///C:/Windows/win.ini"):
            with self.subTest(value=value), self.assertRaises(server.InputError):
                server.parse_tiktok_url(value)

    def test_stream_selection(self):
        flv = {"url": "https://media.example/stream.flv", "ext": "flv", "height": 720}
        hls = {"url": "https://media.example/index.m3u8", "height": 1080}
        audio = {"url": "https://media.example/audio.flv", "ext": "flv", "vcodec": "none"}
        self.assertEqual(server.stream_format({"formats": [hls, audio, flv]}), flv)


class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.server = server.ViewerServer(("127.0.0.1", 0), {"https://example.github.io"})
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.worker = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.worker.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.cleanup()
        self.server.server_close()
        self.worker.join(3)

    def test_health(self):
        with urlopen(self.base + "/api/health") as response:
            self.assertTrue(json.load(response)["ok"])

    def test_frontend(self):
        with urlopen(self.base + "/") as response:
            self.assertIn(b"<html", response.read())
        with urlopen(self.base + "/app.js") as response:
            self.assertGreater(len(response.read()), 100)
        with urlopen(self.base + "/account.js") as response:
            self.assertGreater(len(response.read()), 100)
        with self.assertRaises(HTTPError):
            urlopen(self.base + "/server.py")

    def test_cors_preauthorization(self):
        request = Request(self.base + "/api/start", method="OPTIONS", headers={"Origin": "https://example.github.io"})
        with urlopen(request) as response:
            self.assertEqual(response.status, 204)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], "https://example.github.io")
        with self.assertRaises(HTTPError) as caught:
            urlopen(Request(self.base + "/api/health", headers={"Origin": "https://untrusted.example"}))
        self.assertEqual(caught.exception.code, 403)

    def test_reject_untrusted_post(self):
        request = Request(self.base + "/api/start", method="POST",
                          headers={"Content-Type": "application/json", "Origin": "https://untrusted.example"},
                          data=b'{"url":"@demo"}')
        with self.assertRaises(HTTPError) as caught:
            urlopen(request)
        self.assertEqual(caught.exception.code, 403)

    def test_invalid_input(self):
        request = Request(self.base + "/api/start", method="POST", headers={"Content-Type": "application/json"},
                          data=b'{"url":"https://example.com/anything"}')
        with self.assertRaises(HTTPError) as caught:
            urlopen(request)
        self.assertEqual(caught.exception.code, 400)

    def test_authenticated_mode_requires_a_connected_account(self):
        request = Request(self.base + "/api/start", method="POST", headers={"Content-Type": "application/json"},
                          data=b'{"url":"@demo","mode":"authenticated"}')
        with self.assertRaises(HTTPError) as caught:
            urlopen(request)
        self.assertEqual(caught.exception.code, 400)

    def test_account_status_and_login_request(self):
        with urlopen(self.base + "/api/account/status") as response:
            self.assertIn(json.load(response)["state"], {"idle", "error"})
        with patch.object(self.server.account, "start_login", return_value={"state": "opening", "message": "Login openen"}) as start:
            req = Request(self.base + "/api/account/login", method="POST", headers={"Content-Type": "application/json"},
                          data=b'{"email":"demo@example.com"}')
            with urlopen(req) as response:
                self.assertEqual(json.load(response)["state"], "opening")
            start.assert_called_once_with("demo@example.com")

    def test_authenticated_mode_starts_only_with_ready_account(self):
        with patch.object(self.server.account, "status", return_value={"state": "ready", "message": "Verbonden"}), \
             patch("server.run_session") as worker:
            req = Request(self.base + "/api/start", method="POST", headers={"Content-Type": "application/json"},
                          data=b'{"url":"@demo","mode":"authenticated"}')
            if not server.command_path("ffmpeg"):
                self.skipTest("FFmpeg not installed")
            with urlopen(req) as response:
                self.assertEqual(response.status, 202)
                identifier = json.load(response)["id"]
            self.assertEqual(self.server.get_session(identifier).mode, "authenticated")
            self.assertIs(worker.call_args.args[-1], self.server.account)

    def test_playlist_response(self):
        identifier = "a" * 32
        folder = Path(self.server.temp.name) / identifier
        folder.mkdir()
        (folder / "index.m3u8").write_text("#EXTM3U\n#EXT-X-VERSION:3\n", encoding="utf-8")
        self.server.sessions[identifier] = server.Session(identifier, "@demo", folder)
        with urlopen(self.base + f"/media/{identifier}/index.m3u8") as response:
            self.assertEqual(response.headers["Content-Type"], "application/vnd.apple.mpegurl")
            self.assertTrue(response.read().startswith(b"#EXTM3U"))


@unittest.skipUnless(server.command_path("ffmpeg"), "FFmpeg not installed")
class EncodingTests(unittest.TestCase):
    def test_hls_from_generated_fixture(self):
        ffmpeg = server.command_path("ffmpeg")
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root / "fixture.mp4"
            subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i",
                            "testsrc2=size=320x240:rate=30", "-f", "lavfi", "-i", "sine=frequency=440",
                            "-t", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", str(source)],
                           check=True, timeout=30, capture_output=True)
            subprocess.run(server.ffmpeg_args(ffmpeg, {"url": str(source)}, root),
                           check=True, timeout=30, capture_output=True)
            self.assertTrue((root / "index.m3u8").exists())
            self.assertTrue(list(root.glob("segment-*.ts")))
            self.assertIn("#EXTINF", (root / "index.m3u8").read_text())


if __name__ == "__main__":
    unittest.main()
