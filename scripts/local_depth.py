import argparse
import json
import logging
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
from urllib.parse import parse_qsl

import cv2
import numpy as np
import onnxruntime as ort

if __package__:
    from .local_model_runtime import request_log
else:
    from local_model_runtime import request_log


ADDRESS = ("127.0.0.1", 8765)
WIDTH, HEIGHT = 259, 147
MAX_SIDE = 252
STEP = 14
BINARY = "application/octet-stream"
LOOPBACK = r"(?:localhost|127\.0\.0\.1)"
HOST = re.compile(rf"{LOOPBACK}(?::8765)?", re.ASCII | re.IGNORECASE)
ORIGIN = re.compile(rf"https?://{LOOPBACK}(?::([0-9]{{1,5}}))?", re.ASCII | re.IGNORECASE)
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def dimensions(query):
    if not query:
        return WIDTH, HEIGHT
    pairs = parse_qsl(query, strict_parsing=True, max_num_fields=2, keep_blank_values=True)
    fields = dict(pairs)
    if fields.keys() != {"width", "height"}:
        raise ValueError
    if not all(re.fullmatch(r"[0-9]{1,3}", value) for value in fields.values()):
        raise ValueError
    width, height = int(fields["width"]), int(fields["height"])
    if not (14 <= width <= 518 and 14 <= height <= 294):
        raise ValueError
    return width, height


def side_limit(value):
    return max(STEP, int(value) // STEP * STEP)


def model_size(length, longest, max_side=MAX_SIDE):
    scale = min(1, max_side / longest)
    return min(max_side, max(STEP, round(length * scale / STEP) * STEP))


def predict(session, frame, width=WIDTH, height=HEIGHT, max_side=MAX_SIDE):
    rgba = np.frombuffer(frame, np.uint8).reshape(height, width, 4)
    rgb = cv2.cvtColor(rgba, cv2.COLOR_RGBA2RGB)
    longest = max(width, height)
    size = model_size(width, longest, max_side), model_size(height, longest, max_side)
    resized = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC)
    pixels = (resized.astype(np.float32) / 255.0 - MEAN) / STD
    tensor = np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])
    depth = session.run(["predicted_depth"], {"pixel_values": tensor})[0][0]
    result = cv2.resize(depth, (width, height), interpolation=cv2.INTER_CUBIC)
    return result.astype("<f4", copy=False).tobytes()


class DepthHandler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, format, *args):
        pass

    def check_origin(self):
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
        return True

    def check_request(self):
        if not self.check_origin():
            return False
        path, _, query = self.path.partition("?")
        if path != "/depth":
            self.send_error(404)
            return False
        try:
            self.width, self.height = dimensions(query)
        except ValueError:
            self.send_error(400)
            return False
        return True

    def send_cors(self):
        self.send_header("Vary", "Origin")
        if "Origin" in self.headers:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])

    def do_GET(self):
        if not self.check_origin():
            return
        if self.path != "/health":
            self.send_error(404)
            return
        body = json.dumps({"status": "ok", "max_side": self.max_side()}).encode()
        self.send_response(200)
        self.send_cors()
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def max_side(self):
        return getattr(self.server, "max_side", MAX_SIDE)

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
        mode = "crop" if "?" in self.path else "full"
        with request_log("depth", mode=mode, pointCount=0) as metrics:
            self.post_depth(metrics)

    def post_depth(self, metrics):
        if not self.check_request():
            return
        if self.headers.get_all("Content-Type") != [BINARY] or "Content-Encoding" in self.headers:
            self.send_error(415)
            return
        length = self.width * self.height * 4
        if self.headers.get_all("Content-Length") != [str(length)] or "Transfer-Encoding" in self.headers:
            self.send_error(400)
            return
        frame = self.rfile.read(length)
        if len(frame) != length:
            self.send_error(400)
            return
        with self.server.inference_lock:
            result = predict(self.server.session, frame, self.width, self.height, self.max_side())
        self.send_response(200)
        self.send_cors()
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", BINARY)
        self.send_header("Content-Length", str(len(result)))
        self.end_headers()
        self.wfile.write(result)
        metrics.update(status="ok", pointCount=len(result) // 4)


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description="Run Depth Anything V2 Small on this computer.")
    parser.add_argument("--model", required=True, help="Specify the path to the ONNX model.")
    parser.add_argument("--max-side", type=side_limit, default=MAX_SIDE, help="Limit the longest model input side in pixels.")
    args = parser.parse_args()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    session = ort.InferenceSession(args.model, options, providers=["CPUExecutionProvider"])
    with ThreadingHTTPServer(ADDRESS, DepthHandler) as server:
        server.session = session
        server.max_side = args.max_side
        server.inference_lock = Lock()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
