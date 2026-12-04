import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import numpy as np

from audio_pipeline import compute_fbank, decode_audio
from server import Handler
from wenet_engine import decode_ctc


class SpeechTests(unittest.TestCase):
    def test_audio_and_features(self):
        root = Path(__file__).resolve().parent
        samples = decode_audio(Path(os.getenv("WENET_SAMPLE", str(root.parent / "WeNet/sample.wav"))).read_bytes())
        self.assertAlmostEqual(len(samples) / 16000, 10.24, places=2)
        config = json.loads((root / "wenet_config.json").read_text(encoding="utf-8"))
        features = compute_fbank(samples, config)
        self.assertEqual(features.shape[1], 80)
        self.assertTrue(np.isfinite(features).all())
        with self.assertRaises(ValueError):
            decode_audio(b"invalid audio")

    def test_ctc(self):
        config = {"output_kind": "token_ids", "blank_id": 0, "ignored_tokens": []}
        self.assertEqual(decode_ctc(np.array([[1, 1, 0, 1, 2]]), {0: "", 1: "开", 2: "始"}, config), "开开始")
        with self.assertRaises(ValueError):
            decode_ctc(np.array([1]), {}, config)

    def test_http_forwarding(self):
        class Recognizer(BaseHTTPRequestHandler):
            payload = {"text": "开始分拣"}

            def do_POST(self):
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(200)
                self.end_headers()
                self.wfile.write(json.dumps(self.payload).encode())

        upstream = ThreadingHTTPServer(("127.0.0.1", 0), Recognizer)
        gateway = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        for service in (upstream, gateway):
            threading.Thread(target=service.serve_forever, daemon=True).start()
        endpoint = f"http://127.0.0.1:{gateway.server_port}/transcribe"
        try:
            with patch.dict(os.environ, {"WENET_SERVICE_URL": f"http://127.0.0.1:{upstream.server_port}", "WENET_LOCAL": "0"}):
                for value in ("开始分拣", ""):
                    Recognizer.payload = {"text": value}
                    request = Request(endpoint, data=b"audio", headers={"Content-Type": "audio/wav"})
                    self.assertEqual(json.load(urlopen(request))["text"], value)
                Recognizer.payload = {"unexpected": True}
                with self.assertRaises(HTTPError) as error:
                    urlopen(Request(endpoint, data=b"audio", headers={"Content-Type": "audio/wav"}))
                self.assertEqual(error.exception.code, 502)
                with patch("server.urlopen", side_effect=TimeoutError()):
                    with self.assertRaises(HTTPError) as error:
                        urlopen(Request(endpoint, data=b"audio", headers={"Content-Type": "audio/wav"}))
                    self.assertEqual(error.exception.code, 502)
        finally:
            for service in (upstream, gateway):
                service.shutdown()
                service.server_close()


if __name__ == "__main__":
    unittest.main()
