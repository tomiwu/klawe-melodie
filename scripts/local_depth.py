import argparse
import logging
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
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
BINARY = "application/octet-stream"
COMPUTE_UNITS = ("all", "cpu_and_ne", "cpu_and_gpu", "cpu_only")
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


def model_size(length):
    return max(14, round(2 * length / 14) * 14)


class CoreMLSession:
    def __init__(self, model, to_image):
        description = model.get_spec().description
        source = description.input[0]
        self.model = model
        self.to_image = to_image
        self.input_name = source.name
        self.output_name = description.output[0].name
        self.size = source.type.imageType.width, source.type.imageType.height

    def infer(self, rgb):
        resized = cv2.resize(rgb, self.size, interpolation=cv2.INTER_CUBIC)
        output = self.model.predict({self.input_name: self.to_image(resized)})
        depth = np.asarray(output[self.output_name], dtype=np.float32)
        return depth.squeeze() if depth.ndim > 2 else depth


def infer_onnx(session, rgb):
    height, width = rgb.shape[:2]
    size = model_size(width), model_size(height)
    resized = cv2.resize(rgb, size, interpolation=cv2.INTER_CUBIC)
    pixels = (resized.astype(np.float32) / 255.0 - MEAN) / STD
    tensor = np.ascontiguousarray(pixels.transpose(2, 0, 1)[None])
    return session.run(["predicted_depth"], {"pixel_values": tensor})[0][0]


def predict(session, frame, width=WIDTH, height=HEIGHT):
    rgba = np.frombuffer(frame, np.uint8).reshape(height, width, 4)
    rgb = cv2.cvtColor(rgba, cv2.COLOR_RGBA2RGB)
    depth = session.infer(rgb) if isinstance(session, CoreMLSession) else infer_onnx(session, rgb)
    result = cv2.resize(depth, (width, height), interpolation=cv2.INTER_CUBIC)
    return result.astype("<f4", copy=False).tobytes()


def load_coreml(path, compute_units):
    import coremltools as ct
    from PIL import Image

    model = ct.models.MLModel(path, compute_units=ct.ComputeUnit[compute_units.upper()])
    return CoreMLSession(model, Image.fromarray)


def load_session(path, compute_units):
    if Path(path).suffix == ".mlpackage":
        return load_coreml(path, compute_units)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 4
    return ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])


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
            result = predict(self.server.session, frame, self.width, self.height)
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
    parser.add_argument("--model", required=True, help="Specify the path to the ONNX or .mlpackage model.")
    parser.add_argument(
        "--compute-units",
        choices=COMPUTE_UNITS,
        default="cpu_and_ne",
        help="Select the compute units for a Core ML model.",
    )
    args = parser.parse_args()
    session = load_session(args.model, args.compute_units)
    with ThreadingHTTPServer(ADDRESS, DepthHandler) as server:
        server.session = session
        server.inference_lock = Lock()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
