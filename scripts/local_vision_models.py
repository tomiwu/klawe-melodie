import argparse
import base64
import binascii
import importlib.util
import json
import logging
import math
import re
import shlex
import shutil
import struct
import subprocess
import tempfile
import time
import zlib
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock

if __package__:
    from .local_model_runtime import DEVICES, detect_device, log_failure, request_log
else:
    from local_model_runtime import DEVICES, detect_device, log_failure, request_log


HOST_ADDRESS = "127.0.0.1"
DEFAULT_PORT = 8767
RAW_WIDTH, RAW_HEIGHT = 259, 147
RAW_BYTES = RAW_WIDTH * RAW_HEIGHT * 4
MAX_BODY = 8 * 1024 * 1024
MAX_SIDE = 4096
MAX_HANDS = 4
JOINT_COUNT = 21
VERTEX_COUNT = 778
FACE_COUNT = 1538
BETA_COUNT = 10
DEFAULT_WILOR_CONFIDENCE = 0.6
MIRAGE_TIMEOUT = 5
JSON_TYPE = "application/json"
BINARY = "application/octet-stream"
LOOPBACK = r"(?:localhost|127\.0\.0\.1)"
ORIGIN = re.compile(
    rf"(?:https?://{LOOPBACK}(?::([0-9]{{1,5}}))?|https://[a-z0-9][a-z0-9-]*\.github\.io)",
    re.ASCII | re.IGNORECASE,
)
PIANO_TASK = (
    "Piano only. Find the hands above the piano keyboard. "
    "Report the hand boxes, the hand count, how much of the keyboard is hidden "
    "and how sure you are that the playing zone is visible. "
    "Answer with JSON that has only the keys hands, handCount, keyboardOcclusion "
    "and activeZoneConfidence. Do not describe anything else."
)
MIRAGE_COMMAND = "mirage-lens --image {image} --prompt {task} --format json"


class BadRequest(Exception):
    pass


@dataclass(frozen=True)
class Image:
    width: int
    height: int
    rgba: bytes


@dataclass(frozen=True)
class Frame:
    image: Image
    roi: tuple | None


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def unit(value):
    return min(1.0, max(0.0, float(value))) if is_number(value) else 0.0


def parse_roi(value):
    if value is None:
        return None
    if not isinstance(value, list) or len(value) != 4 or not all(is_number(v) for v in value):
        raise BadRequest
    x, y, w, h = (float(v) for v in value)
    if min(x, y) < 0 or w <= 0 or h <= 0 or x + w > 1.000001 or y + h > 1.000001:
        raise BadRequest
    return (x, y, min(w, 1 - x), min(h, 1 - y))


def is_side(value):
    return isinstance(value, int) and not isinstance(value, bool) and 0 < value <= MAX_SIDE


def decode_json_frame(payload):
    if not isinstance(payload, dict):
        raise BadRequest
    width, height = payload.get("width"), payload.get("height")
    if not is_side(width) or not is_side(height):
        raise BadRequest
    try:
        rgba = base64.b64decode(payload.get("rgba", ""), validate=True)
    except (binascii.Error, TypeError, ValueError):
        raise BadRequest
    if len(rgba) != width * height * 4:
        raise BadRequest
    return Frame(Image(width, height, rgba), parse_roi(payload.get("roi")))


def decode_raw_frame(body):
    if len(body) != RAW_BYTES:
        raise BadRequest
    return Frame(Image(RAW_WIDTH, RAW_HEIGHT, body), None)


def crop(image, roi):
    if roi is None:
        return image
    x0 = min(image.width - 1, int(roi[0] * image.width))
    y0 = min(image.height - 1, int(roi[1] * image.height))
    x1 = min(image.width, max(x0 + 1, math.ceil((roi[0] + roi[2]) * image.width)))
    y1 = min(image.height, max(y0 + 1, math.ceil((roi[1] + roi[3]) * image.height)))
    stride = image.width * 4
    rows = [image.rgba[y * stride + x0 * 4 : y * stride + x1 * 4] for y in range(y0, y1)]
    return Image(x1 - x0, y1 - y0, b"".join(rows))


def png_bytes(image):
    stride = image.width * 4
    rows = b"".join(b"\x00" + image.rgba[y * stride : (y + 1) * stride] for y in range(image.height))

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))

    header = struct.pack(">IIBBBBB", image.width, image.height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def restrict_hand(raw, roi):
    box = raw.get("box") if isinstance(raw, dict) else None
    if not isinstance(box, list) or len(box) != 4 or not all(is_number(v) for v in box):
        return None
    x, y, w, h = (unit(v) for v in box)
    rx, ry, rw, rh = roi or (0.0, 0.0, 1.0, 1.0)
    return {
        "box": [rx + x * rw, ry + y * rh, min(w * rw, 1 - rx - x * rw), min(h * rh, 1 - ry - y * rh)],
        "confidence": unit(raw.get("confidence")),
    }


def restrict_mirage(raw, roi):
    raw = raw if isinstance(raw, dict) else {}
    found = raw.get("hands") if isinstance(raw.get("hands"), list) else []
    hands = [h for h in (restrict_hand(item, roi) for item in found) if h is not None][:MAX_HANDS]
    return {
        "available": True,
        "hands": hands,
        "handCount": len(hands),
        "keyboardOcclusion": unit(raw.get("keyboardOcclusion")),
        "activeZoneConfidence": unit(raw.get("activeZoneConfidence")),
    }


def valid_vector(value, count, check=is_number):
    return isinstance(value, (list, tuple)) and len(value) == count and all(check(item) for item in value)


def valid_index(value):
    return type(value) is int and 0 <= value < VERTEX_COUNT


def valid_point(value):
    return valid_vector(value, 3)


def restrict_wilor(hands):
    candidates = hands[:2] if isinstance(hands, (list, tuple)) else ()
    result = []
    for hand in candidates:
        if not isinstance(hand, dict) or hand.get("handedness") not in ("Left", "Right"):
            continue
        joints = hand.get("joints")
        if not valid_vector(joints, JOINT_COUNT, valid_point):
            continue
        clean = {
            "handedness": hand["handedness"],
            "confidence": unit(hand.get("confidence")),
            "joints": joints,
        }
        if "vertices" in hand or "faces" in hand:
            vertices, faces = hand.get("vertices"), hand.get("faces")
            if not valid_vector(vertices, VERTEX_COUNT, valid_point):
                continue
            if not valid_vector(faces, FACE_COUNT, lambda face: valid_vector(face, 3, valid_index)):
                continue
            clean.update(vertices=vertices, faces=faces)
        if "betas" in hand:
            if not valid_vector(hand["betas"], BETA_COUNT):
                continue
            clean["betas"] = hand["betas"]
        result.append(clean)
    return {"available": True, "hands": result}


def millimeters(points):
    return [[float(c) * 1000.0 for c in point] for point in points]


def wilor_hands(outputs, faces=None):
    if hasattr(faces, "tolist"):
        faces = faces.tolist()
    hands = []
    for output in outputs[:2]:
        predictions = output["wilor_preds"]
        right = output["is_right"]
        hand = {
            "handedness": "Right" if right else "Left",
            "confidence": float(output.get("confidence", DEFAULT_WILOR_CONFIDENCE)),
            "joints": millimeters(predictions["pred_keypoints_3d"][0]),
        }
        if "pred_vertices" in predictions:
            hand["vertices"] = millimeters(predictions["pred_vertices"][0])
            if faces is not None:
                hand["faces"] = faces if right else [face[::-1] for face in faces]
        mano = predictions.get("pred_mano_params") or {}
        betas = mano.get("betas", predictions.get("betas"))
        if betas is not None:
            hand["betas"] = [float(value) for value in betas[0]]
        hands.append(hand)
    return hands


def command_line(template, image, task):
    values = {"image": str(image), "task": task}
    parts = shlex.split(template)
    return [part.replace("{image}", values["image"]).replace("{task}", values["task"]) for part in parts]


class MirageLens:
    name = "mirage-lens"

    def __init__(self, template=MIRAGE_COMMAND):
        self.template = template
        self.program = shutil.which(shlex.split(template)[0])

    @property
    def available(self):
        return self.program is not None

    @property
    def reason(self):
        return "" if self.available else "mirage-lens is not installed"

    def analyze(self, image):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "frame.png"
            path.write_bytes(png_bytes(image))
            argv = command_line(self.template, path, PIANO_TASK)
            argv[0] = self.program
            done = subprocess.run(argv, capture_output=True, timeout=MIRAGE_TIMEOUT, check=True)
        try:
            return json.loads(done.stdout)
        except ValueError as error:
            raise RuntimeError(f"Mirage returned invalid JSON; stderr={done.stderr!r}") from error


class WilorMini:
    name = "wilor-mini"

    def __init__(self, device="auto"):
        self.available = importlib.util.find_spec("wilor_mini") is not None
        self.device = detect_device(device)
        self.pipeline = None

    @property
    def reason(self):
        return "" if self.available else "wilor-mini is not installed"

    def load(self):
        import torch
        from wilor_mini.pipelines.wilor_hand_pose3d_estimation_pipeline import WiLorHandPose3dEstimationPipeline

        device = torch.device(self.device)
        return WiLorHandPose3dEstimationPipeline(device=device, dtype=torch.float32, verbose=False)

    def predict(self, image):
        import numpy as np

        if self.pipeline is None:
            self.pipeline = self.load()
        pixels = np.frombuffer(image.rgba, np.uint8).reshape(image.height, image.width, 4)[:, :, :3]
        outputs = self.pipeline.predict(np.ascontiguousarray(pixels))
        return wilor_hands(outputs, self.pipeline.wilor_model.mano.faces)


def describe(backend):
    return {"available": backend.available, "backend": backend.name, "reason": backend.reason}


def unavailable(backend):
    return {"available": False, "reason": backend.reason or "model is not ready"}


def run_mirage(server, frame):
    backend = server.mirage
    if not backend.available:
        return unavailable(backend)
    with server.inference_lock:
        started = time.monotonic_ns()
        try:
            raw = backend.analyze(crop(frame.image, frame.roi))
            return restrict_mirage(raw, frame.roi)
        except Exception as error:
            log_failure(backend.name, "external", started, error)
            return {"available": False, "reason": "mirage failed to run"}


def run_wilor(server, frame, metrics):
    backend = server.wilor
    if not backend.available:
        return unavailable(backend)
    with server.inference_lock:
        started = time.monotonic_ns()
        try:
            hands = backend.predict(crop(frame.image, frame.roi))
            return restrict_wilor(hands)
        except Exception as error:
            if isinstance(error, TimeoutError):
                metrics["status"] = "timeout"
            log_failure(backend.name, getattr(backend, "device", "unknown"), started, error)
            return {"available": False, "reason": "wilor-mini failed to run"}


class VisionHandler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, format, *args):
        pass

    def host_pattern(self):
        return re.compile(rf"{LOOPBACK}(?::{self.server.server_address[1]})?", re.ASCII | re.IGNORECASE)

    def check_request(self):
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        if len(hosts) != 1 or not self.host_pattern().fullmatch(hosts[0]):
            self.send_error(403)
            return False
        if origins:
            match = ORIGIN.fullmatch(origins[0])
            if len(origins) != 1 or not match or int(match[1] or 0) > 65535:
                self.send_error(403)
                return False
        return True

    def send_cors(self):
        self.send_header("Vary", "Origin")
        if "Origin" in self.headers:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])

    def send_json(self, payload):
        body = json.dumps(payload).encode()
        self.send_response(200)
        self.send_cors()
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", JSON_TYPE)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        if not self.check_request():
            return
        method = self.headers.get("Access-Control-Request-Method", "POST")
        allowed = {"/health": "GET", "/mirage": "POST", "/wilor": "POST"}.get(self.path)
        if "Origin" not in self.headers or allowed is None or method != allowed:
            self.send_error(403)
            return
        self.send_response(204)
        self.send_cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "600")
        self.end_headers()

    def do_GET(self):
        if not self.check_request():
            return
        if self.path != "/health":
            self.send_error(404)
            return
        self.send_json({"status": "ok", "mirage": describe(self.server.mirage), "wilor": describe(self.server.wilor)})

    def read_frame(self):
        lengths = self.headers.get_all("Content-Length", [])
        if len(lengths) != 1 or not lengths[0].isdigit() or "Transfer-Encoding" in self.headers:
            raise BadRequest
        length = int(lengths[0])
        if length > MAX_BODY:
            raise BadRequest
        body = self.rfile.read(length)
        if len(body) != length:
            raise BadRequest
        if self.headers.get_content_type() == BINARY:
            return decode_raw_frame(body)
        try:
            return decode_json_frame(json.loads(body))
        except ValueError:
            raise BadRequest

    def do_POST(self):
        if self.path == "/wilor":
            with request_log("wilor", handsReturned=0, hasMesh=False) as metrics:
                self.post_frame(metrics)
        else:
            self.post_frame(None)

    def post_frame(self, metrics):
        if not self.check_request():
            return
        if self.path not in ("/mirage", "/wilor"):
            self.send_error(404)
            return
        if self.headers.get_content_type() not in (JSON_TYPE, BINARY) or "Content-Encoding" in self.headers:
            self.send_error(415)
            return
        try:
            frame = self.read_frame()
        except BadRequest:
            self.send_error(400)
            return
        if metrics is None:
            self.send_json(run_mirage(self.server, frame))
            return
        result = run_wilor(self.server, frame, metrics)
        self.send_json(result)
        if result["available"]:
            hands = result["hands"]
            mesh = any(len(hand.get("vertices", [])) == VERTEX_COUNT for hand in hands)
            metrics.update(status="ok", handsReturned=len(hands), hasMesh=mesh)


class VisionServer(ThreadingHTTPServer):
    def __init__(self, address, mirage, wilor):
        super().__init__(address, VisionHandler)
        self.mirage = mirage
        self.wilor = wilor
        self.inference_lock = Lock()


def main():
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    parser = argparse.ArgumentParser(description="Run local Mirage and WiLoR-mini helpers on this computer.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Specify the loopback port.")
    parser.add_argument("--device", choices=DEVICES, default="auto", help="Select the WiLoR-mini device.")
    parser.add_argument("--mirage-command", default=MIRAGE_COMMAND, help="Specify the Mirage command template.")
    args = parser.parse_args()
    with VisionServer((HOST_ADDRESS, args.port), MirageLens(args.mirage_command), WilorMini(args.device)) as server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
