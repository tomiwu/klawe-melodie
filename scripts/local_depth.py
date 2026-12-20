import argparse
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

import cv2
import numpy as np
import onnxruntime as ort


ADDRESS = ("127.0.0.1", 8765)
WIDTH, HEIGHT = 259, 147
FRAME_BYTES = WIDTH * HEIGHT * 4
BINARY = "application/octet-stream"
LOOPBACK = r"(?:localhost|127\.0\.0\.1)"
HOST = re.compile(rf"{LOOPBACK}(?::8765)?", re.ASCII | re.IGNORECASE)
ORIGIN = re.compile(rf"https?://{LOOPBACK}(?::([0-9]{{1,5}}))?", re.ASCII | re.IGNORECASE)
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def predict(session, frame):
    rgba = np.frombuffer(frame, np.uint8).reshape(HEIGHT, WIDTH, 4)
    rgb = cv2.cvtColor(rgba, cv2.COLOR_RGBA2RGB)
    resized = cv2.resize(rgb, (2 * WIDTH, 2 * HEIGHT), interpolation=cv2.INTER_CUBIC)
    pixels = (resized.astype(np.float32) / 255.0 - MEAN) / STD
    tensor = np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])
    depth = session.run(["predicted_depth"], {"pixel_values": tensor})[0][0]
    result = cv2.resize(depth, (WIDTH, HEIGHT), interpolation=cv2.INTER_CUBIC)
    return result.astype("<f4", copy=False).tobytes()


class DepthHandler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, format, *args):
        pass

    def check_request(self):
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        if len(hosts) != 1 or not HOST.fullmatch(hosts[0]):
            self.send_error(403)
            return False
        if origins:
            match = ORIGIN.fullmatch(origins[0])
            if len(origins) != 1 or not match or int(match[1] or 0) > 65535:
                self.send_error(403)
                return False
        if self.path != "/depth":
            self.send_error(404)
            return False
        return True

    def send_cors(self):
        self.send_header("Vary", "Origin")
        if "Origin" in self.headers:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])

    def do_OPTIONS(self):
        if not self.check_request():
            return
        if "Origin" not in self.headers or self.headers.get("Access-Control-Request-Method", "POST") != "POST":
            self.send_error(403)
            return
        self.send_response(204)
        self.send_cors()
        self.send_header("Access-Control-Allow-Methods", "POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_POST(self):
        if not self.check_request():
            return
        if self.headers.get_all("Content-Type") != [BINARY] or "Content-Encoding" in self.headers:
            self.send_error(415)
            return
        if self.headers.get_all("Content-Length") != [str(FRAME_BYTES)] or "Transfer-Encoding" in self.headers:
            self.send_error(400)
            return
        frame = self.rfile.read(FRAME_BYTES)
        if len(frame) != FRAME_BYTES:
            self.send_error(400)
            return
        with self.server.inference_lock:
            result = predict(self.server.session, frame)
        self.send_response(200)
        self.send_cors()
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", BINARY)
        self.send_header("Content-Length", str(len(result)))
        self.end_headers()
        self.wfile.write(result)


def main():
    parser = argparse.ArgumentParser(description="Run Depth Anything V2 Small on this computer.")
    parser.add_argument("--model", required=True, help="Specify the path to the ONNX model.")
    args = parser.parse_args()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(args.model, options, providers=["CPUExecutionProvider"])
    with ThreadingHTTPServer(ADDRESS, DepthHandler) as server:
        server.session = session
        server.inference_lock = Lock()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
