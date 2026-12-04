"""Audio upload gateway. Configure WENET_SERVICE_URL for the device recognizer."""
import json
import os
import socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

MAX_BYTES = 20 * 1024 * 1024
engine = None


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        if self.path == "/health":
            self.reply(200, {"status": "ok", "recognizer_configured": bool(os.getenv("WENET_SERVICE_URL"))})
        else:
            self.reply(404, {"detail": "接口不存在"})

    def do_POST(self):
        if self.path != "/transcribe":
            self.reply(404, {"detail": "接口不存在"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            size = 0
        if not 0 < size <= MAX_BYTES:
            self.reply(400, {"detail": "音频大小需要在 20 MB 以内且不能为空"})
            return
        content_type = self.headers.get("Content-Type", "").split(";")[0]
        if not content_type.startswith("audio/") and content_type != "application/octet-stream":
            self.reply(415, {"detail": "请提交音频文件"})
            return
        data = self.rfile.read(size)
        if len(data) != size:
            self.reply(400, {"detail": "音频传输不完整"})
            return
        endpoint = os.getenv("WENET_SERVICE_URL")
        if os.getenv("WENET_LOCAL") == "1":
            global engine
            try:
                from wenet_engine import WeNetEngine
                if engine is None:
                    engine = WeNetEngine()
                self.reply(200, {"text": engine.transcribe(data), "engine": "wenet"})
            except ValueError as error:
                self.reply(422, {"detail": str(error)})
            except Exception as error:
                self.log_error("Local inference failed: %s", error)
                self.reply(503, {"detail": str(error)})
            return
        if not endpoint:
            self.reply(503, {"detail": "音频已接收，WeNet 识别引擎尚未接入", "code": "RECOGNIZER_UNAVAILABLE"})
            return
        request = Request(endpoint, data=data, headers={"Content-Type": content_type}, method="POST")
        try:
            with urlopen(request, timeout=45) as response:
                result = json.loads(response.read())
            if not isinstance(result, dict) or not isinstance(result.get("text"), str):
                raise ValueError("识别服务需要返回 text 字符串")
            self.reply(200, {"text": result["text"], "engine": "wenet"})
        except (HTTPError, URLError, TimeoutError, socket.timeout, ValueError) as error:
            self.log_error("Recognizer failed: %s", error)
            self.reply(502, {"detail": "WeNet 服务调用失败，请检查设备服务和返回格式"})


if __name__ == "__main__":
    address = ("127.0.0.1", 8010)
    print("Speech gateway: http://127.0.0.1:8010", flush=True)
    ThreadingHTTPServer(address, Handler).serve_forever()
