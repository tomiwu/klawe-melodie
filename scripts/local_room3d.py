import argparse
import base64
import binascii
import importlib.util
import json
import platform
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from email import policy
from email.parser import BytesParser
from functools import cache, partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from typing import Callable, Optional
from urllib.parse import parse_qs, urlsplit

if __package__:
    from .local_model_runtime import DEVICES, detect_device, log_failure
else:
    from local_model_runtime import DEVICES, detect_device, log_failure


HOST_NAME = "127.0.0.1"
DEFAULT_PORT = 8766
BINARY = "application/octet-stream"
JSON = "application/json"
IMAGE_TYPES = {"image/png", "image/jpeg", BINARY}
MAX_IMAGE_BYTES = 32 * 1024 * 1024
MAX_JSON_BYTES = 96 * 1024 * 1024
MIN_FRAMES = 2
MAX_FRAMES = 3
MAX_POINTS = 400_000
DEFAULT_PAD = 0.5
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
JPEG_FRAME_MARKERS = frozenset(range(0xC0, 0xD0)) - {0xC4, 0xC8, 0xCC}
ALLOWED_METHODS = "GET, POST, OPTIONS"
EXPOSED_HEADERS = "X-Room-Format, X-Image-Width, X-Image-Height"
LOOPBACK = r"(?:localhost|127\.0\.0\.1)"
ORIGIN = re.compile(rf"https?://{LOOPBACK}(?::([0-9]{{1,5}}))?", re.ASCII | re.IGNORECASE)
DA3_MODEL = "depth-anything/DA3-BASE"
ROUTES = {
    ("GET", "/health"): "handle_health",
    ("POST", "/room/sharp"): "handle_sharp",
    ("POST", "/room/multiview"): "handle_multiview",
}
PATHS = {path for _, path in ROUTES}


@cache
def host_pattern(port):
    return re.compile(rf"{LOOPBACK}(?::{port})?", re.ASCII | re.IGNORECASE)


@dataclass(frozen=True)
class Engines:
    sharp: Optional[Callable] = None
    da3: Optional[Callable] = None
    outpaint: Optional[Callable] = None
    device: str = "cpu"

    def names(self):
        found = {"sharp": self.sharp, "da3": self.da3}
        return [name for name, runner in found.items() if runner is not None]


def write_binary_rgb_ply(points, colors):
    rows = list(zip(points, colors))
    header = (
        "ply\n"
        "format binary_little_endian 1.0\n"
        f"element vertex {len(rows)}\n"
        "property float x\n"
        "property float y\n"
        "property float z\n"
        "property uchar red\n"
        "property uchar green\n"
        "property uchar blue\n"
        "end_header\n"
    )
    record = struct.Struct("<fffBBB")
    body = bytearray(record.size * len(rows))
    for index, ((x, y, z), (red, green, blue)) in enumerate(rows):
        record.pack_into(body, index * record.size, x, y, z, int(red), int(green), int(blue))
    return header.encode("ascii") + bytes(body)


def module_available(name):
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def detect_sharp():
    return sharp_executable() is not None or module_available("sharp")


def detect_da3():
    return module_available("depth_anything_3")


def sharp_executable():
    return shutil.which("sharp", path=str(Path(sys.executable).parent)) or shutil.which("sharp")


def sharp_command():
    found = sharp_executable()
    if found:
        return [found]
    return [sys.executable, "-c", "from sharp.cli import main_cli; main_cli()"]


@cache
def sharp_supports_device(command):
    help_text = subprocess.run(
        [*command, "predict", "--help"], capture_output=True, check=True, timeout=30
    )
    return re.search(rb"(?<!\S)--device(?:\s|=|$)", help_text.stdout + b"\n" + help_text.stderr) is not None


def image_extension(image):
    return ".png" if image.startswith(PNG_SIGNATURE) else ".jpg"


def run_sharp(image, device="cpu"):
    command = sharp_command()
    supports_device = sharp_supports_device(tuple(command))
    if not supports_device and platform.system() == "Darwin":
        raise RuntimeError("This SHARP CLI cannot enforce the selected device on macOS; install a version with --device")
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        source = root / f"room{image_extension(image)}"
        source.write_bytes(image)
        output = root / "out"
        output.mkdir()
        command.extend(["predict", "-i", str(source), "-o", str(output)])
        if supports_device:
            command.extend(["--device", device])
        done = subprocess.run(command, check=True, cwd=root, capture_output=True)
        found = sorted(output.rglob("*.ply"))
        if not found:
            raise RuntimeError(f"sharp wrote no .ply file; stderr={done.stderr!r}")
        return found[0].read_bytes()


def homogeneous(pose):
    import numpy as np

    if pose.shape == (4, 4):
        return pose
    return np.concatenate([pose, [[0, 0, 0, 1]]])


def unproject(depth, intrinsics, rows, cols):
    import numpy as np

    z = depth[rows, cols].astype(np.float64)
    x = (cols - intrinsics[0][2]) * z / intrinsics[0][0]
    y = (rows - intrinsics[1][2]) * z / intrinsics[1][1]
    return z.reshape(-1), np.stack([x, y, z, np.ones_like(z)], axis=-1).reshape(-1, 4)


def fuse_frames(depth, intrinsics, extrinsics, images, limit=MAX_POINTS):
    import numpy as np

    count, height, width = depth.shape
    step = max(1, int(np.ceil(np.sqrt(count * height * width / limit))))
    rows, cols = np.mgrid[0:height:step, 0:width:step]
    first = homogeneous(np.asarray(extrinsics[0]))
    points, colors = [], []
    for index in range(count):
        z, camera = unproject(depth[index], intrinsics[index], rows, cols)
        pose = homogeneous(np.asarray(extrinsics[index]))
        local = (camera @ np.linalg.inv(pose).T @ first.T)[:, :3]
        valid = np.isfinite(local).all(axis=1) & (z > 0)
        points.append(local[valid])
        colors.append(np.asarray(images[index])[rows, cols].reshape(-1, 3)[valid])
    return np.concatenate(points), np.concatenate(colors)


@cache
def load_da3(device):
    import torch
    from depth_anything_3.api import DepthAnything3

    class FullPrecisionDepthAnything3(DepthAnything3):
        @torch.inference_mode()
        def forward(self, *args, **kwargs):
            return self.model(*args, **kwargs)

    return FullPrecisionDepthAnything3.from_pretrained(DA3_MODEL).to(device=device, dtype=torch.float32).eval()


def run_da3_on(device):
    def run(frames):
        with tempfile.TemporaryDirectory() as folder:
            paths = []
            for index, frame in enumerate(frames):
                path = Path(folder) / f"frame{index}{image_extension(frame)}"
                path.write_bytes(frame)
                paths.append(str(path))
            prediction = load_da3(device).inference(paths)
        points, colors = fuse_frames(
            prediction.depth, prediction.intrinsics, prediction.extrinsics, prediction.processed_images
        )
        return write_binary_rgb_ply(points.tolist(), colors.tolist())

    return run


def detect_engines(requested="auto"):
    device = detect_device(requested)
    return Engines(
        sharp=partial(run_sharp, device=device) if detect_sharp() else None,
        da3=run_da3_on(device) if detect_da3() else None,
        outpaint=None,
        device=device,
    )


def png_size(data):
    if len(data) < 24 or not data.startswith(PNG_SIGNATURE):
        return None
    return struct.unpack(">II", data[16:24])


def jpeg_size(data):
    if not data.startswith(b"\xff\xd8"):
        return None
    index = 2
    while index + 9 <= len(data) and data[index] == 0xFF:
        marker = data[index + 1]
        if marker in JPEG_FRAME_MARKERS:
            height, width = struct.unpack(">HH", data[index + 5 : index + 9])
            return width, height
        index += 2 + struct.unpack(">H", data[index + 2 : index + 4])[0]
    return None


def image_size(data):
    return png_size(data) or jpeg_size(data)


def parse_options(query):
    values = parse_qs(query, keep_blank_values=True)
    outpaint = values.get("outpaint", ["0"])[-1]
    pad = float(values.get("pad", [str(DEFAULT_PAD)])[-1])
    if outpaint not in ("0", "1") or not 0.0 <= pad <= 1.0:
        raise ValueError("invalid option")
    return outpaint == "1", pad


def multipart_image(content_type, body):
    prefix = b"Content-Type: " + content_type.encode("latin-1") + b"\r\n\r\n"
    message = BytesParser(policy=policy.default).parsebytes(prefix + body)
    if not message.is_multipart():
        return None
    for part in message.iter_parts():
        payload = part.get_payload(decode=True)
        if payload:
            return payload
    return None


def decode_frames(body):
    try:
        frames = json.loads(body)["frames"]
        if not isinstance(frames, list) or not MIN_FRAMES <= len(frames) <= MAX_FRAMES:
            return None
        decoded = [base64.b64decode(frame, validate=True) for frame in frames]
    except (ValueError, KeyError, TypeError, binascii.Error):
        return None
    return decoded if all(decoded) else None


class RoomHandler(BaseHTTPRequestHandler):
    timeout = 30

    def log_message(self, format, *args):
        pass

    def check_origin(self):
        hosts = self.headers.get_all("Host", [])
        origins = self.headers.get_all("Origin", [])
        if len(hosts) != 1 or not host_pattern(self.server.port).fullmatch(hosts[0]):
            return False
        if not origins:
            return True
        match = ORIGIN.fullmatch(origins[0])
        return len(origins) == 1 and match is not None and int(match[1] or 0) <= 65535

    def send_cors(self):
        self.send_header("Vary", "Origin")
        if "Origin" in self.headers:
            self.send_header("Access-Control-Allow-Origin", self.headers["Origin"])
        self.send_header("Access-Control-Allow-Methods", ALLOWED_METHODS)
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Expose-Headers", EXPOSED_HEADERS)

    def reply(self, status, body, content_type, extra=()):
        self.send_response(status)
        self.send_cors()
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        for name, value in extra:
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def reply_json(self, status, payload):
        self.reply(status, json.dumps(payload).encode("utf-8"), JSON)

    def read_body(self, limit):
        lengths = self.headers.get_all("Content-Length", [])
        if "Transfer-Encoding" in self.headers or "Content-Encoding" in self.headers:
            return None
        if len(lengths) != 1 or not (lengths[0].isascii() and lengths[0].isdigit()):
            return None
        size = int(lengths[0])
        if size == 0 or size > limit:
            return None
        body = self.rfile.read(size)
        return body if len(body) == size else None

    def dispatch(self, method):
        if not self.check_origin():
            self.send_error(403)
            return
        path = urlsplit(self.path).path
        action = ROUTES.get((method, path))
        if action is None:
            self.send_error(405 if path in PATHS else 404)
            return
        getattr(self, action)()

    def do_GET(self):
        self.dispatch("GET")

    def do_POST(self):
        self.dispatch("POST")

    def do_OPTIONS(self):
        path = urlsplit(self.path).path
        requested = self.headers.get("Access-Control-Request-Method", "POST")
        allowed = requested in ALLOWED_METHODS.split(", ")
        if not self.check_origin() or "Origin" not in self.headers or not allowed:
            self.send_error(403)
            return
        if path not in PATHS:
            self.send_error(404)
            return
        self.send_response(204)
        self.send_cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def handle_health(self):
        engines = self.server.engines
        self.reply_json(
            200,
            {"engines": engines.names(), "outpaint": engines.outpaint is not None, "device": engines.device},
        )

    def image_payload(self):
        kind = self.headers.get_content_type()
        if kind != "multipart/form-data" and kind not in IMAGE_TYPES:
            return 415, None
        body = self.read_body(MAX_IMAGE_BYTES)
        if body is not None and kind == "multipart/form-data":
            body = multipart_image(self.headers["Content-Type"], body)
        return (400, None) if not body else (200, body)

    def run_locked(self, engine, runner, *args):
        with self.server.lock:
            started = time.monotonic_ns()
            try:
                return runner(*args)
            except Exception as error:
                log_failure(engine, self.server.engines.device, started, error)
                return None

    def handle_sharp(self):
        status, image = self.image_payload()
        try:
            outpaint, pad = parse_options(urlsplit(self.path).query)
        except ValueError:
            status = status if status != 200 else 400
        if status != 200:
            self.reply_json(status, {"error": "invalid image request"})
            return
        engines = self.server.engines
        if engines.sharp is None:
            self.reply_json(503, {"error": "sharp engine unavailable"})
            return
        source = image
        if outpaint and engines.outpaint is not None:
            source = self.run_locked("outpaint", engines.outpaint, image, pad)
        ply = source and self.run_locked("sharp", engines.sharp, source)
        self.reply_room(ply, "splat-ply", image_size(image))

    def handle_multiview(self):
        if self.headers.get_content_type() != JSON:
            self.reply_json(415, {"error": "expected application/json"})
            return
        body = self.read_body(MAX_JSON_BYTES)
        frames = decode_frames(body) if body else None
        if frames is None:
            self.reply_json(400, {"error": "expected 2 to 3 base64 frames"})
            return
        runner = self.server.engines.da3
        if runner is None:
            self.reply_json(503, {"error": "da3 engine unavailable"})
            return
        self.reply_room(self.run_locked("da3", runner, frames), "points-ply", image_size(frames[0]))

    def reply_room(self, ply, room_format, size):
        if ply is None:
            self.reply_json(500, {"error": "inference failed"})
            return
        extra = [("X-Room-Format", room_format)]
        if size:
            extra += [("X-Image-Width", str(size[0])), ("X-Image-Height", str(size[1]))]
        self.reply(200, ply, BINARY, extra)


def make_server(engines, port=DEFAULT_PORT):
    server = ThreadingHTTPServer((HOST_NAME, port), RoomHandler)
    server.engines = engines
    server.lock = Lock()
    server.port = server.server_address[1]
    return server


def main():
    parser = argparse.ArgumentParser(description="Run local 3D room models on this computer.")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="Specify the loopback port.")
    parser.add_argument("--device", choices=DEVICES, default="auto", help="Select the SHARP and DA3 device.")
    args = parser.parse_args()
    with make_server(detect_engines(args.device), args.port) as server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
