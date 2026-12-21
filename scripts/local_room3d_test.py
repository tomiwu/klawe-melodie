import base64
import http.client
import json
import struct
import subprocess
import sys
import unittest
from pathlib import Path
from threading import Thread
from types import SimpleNamespace
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

import local_room3d as room

PNG = room.PNG_SIGNATURE + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", 640, 480) + b"\x08\x02\x00\x00\x00"
JPEG = b"\xff\xd8\xff\xc0\x00\x11\x08" + struct.pack(">HH", 360, 720) + b"\x03" + b"\x00" * 9
POINTS = [(0.0, 0.5, 1.0), (1.0, 2.0, 3.0)]
COLORS = [(255, 0, 0), (0, 128, 255)]
PLY = room.write_binary_rgb_ply(POINTS, COLORS)


def sharp_runner(image):
    sharp_runner.seen = image
    return PLY


def da3_runner(frames):
    da3_runner.seen = frames
    return PLY


def failing_runner(*args):
    raise RuntimeError("boom")


def outpaint_runner(image, pad):
    outpaint_runner.seen = (image, pad)
    return image + b"+"


class ServerCase(unittest.TestCase):
    engines = room.Engines()

    @classmethod
    def setUpClass(cls):
        cls.server = room.make_server(cls.engines, 0)
        cls.port = cls.server.port
        cls.thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def call(self, method, path, body=None, headers=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        try:
            connection.request(method, path, body=body, headers=headers or {})
            response = connection.getresponse()
            return response.status, response, response.read()
        finally:
            connection.close()

    def post_image(self, path="/room/sharp", body=PNG, kind="image/png", headers=None):
        merged = {"Content-Type": kind, **(headers or {})}
        return self.call("POST", path, body, merged)

    def post_frames(self, frames, headers=None):
        payload = json.dumps({"frames": frames}).encode()
        merged = {"Content-Type": "application/json", **(headers or {})}
        return self.call("POST", "/room/multiview", payload, merged)


class GuardTest(ServerCase):
    engines = room.Engines(sharp_runner, da3_runner, None, "mps")

    def test_rejects_non_loopback_host(self):
        for host in ("example.com", "127.0.0.1.evil.com", "127.0.0.1:1", "localhost:8765"):
            status, _, _ = self.call("GET", "/health", headers={"Host": host})
            self.assertEqual(status, 403, host)

    def test_accepts_loopback_hosts(self):
        for host in (f"127.0.0.1:{self.port}", f"localhost:{self.port}", "LOCALHOST", "127.0.0.1"):
            status, _, _ = self.call("GET", "/health", headers={"Host": host})
            self.assertEqual(status, 200, host)

    def test_rejects_non_loopback_origin(self):
        for origin in ("https://evil.example", "http://127.0.0.1.evil.com", "http://localhost:99999", "null"):
            status, _, _ = self.call("GET", "/health", headers={"Origin": origin})
            self.assertEqual(status, 403, origin)

    def test_accepts_loopback_origin_and_echoes_it(self):
        status, response, _ = self.call("GET", "/health", headers={"Origin": "http://localhost:5173"})
        self.assertEqual(status, 200)
        self.assertEqual(response.getheader("Access-Control-Allow-Origin"), "http://localhost:5173")
        self.assertEqual(response.getheader("Vary"), "Origin")
        self.assertEqual(response.getheader("Access-Control-Allow-Methods"), "GET, POST, OPTIONS")
        self.assertEqual(response.getheader("Access-Control-Allow-Headers"), "Content-Type")
        self.assertEqual(
            response.getheader("Access-Control-Expose-Headers"), "X-Room-Format, X-Image-Width, X-Image-Height"
        )

    def test_omits_allow_origin_without_origin(self):
        _, response, _ = self.call("GET", "/health")
        self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
        self.assertEqual(response.getheader("Vary"), "Origin")

    def test_rejects_unknown_path_and_method(self):
        self.assertEqual(self.call("GET", "/nope")[0], 404)
        self.assertEqual(self.call("GET", "/room/sharp")[0], 405)
        self.assertEqual(self.call("POST", "/health", b"x")[0], 405)

    def test_preflight_succeeds_for_loopback_origin(self):
        headers = {"Origin": "http://127.0.0.1:5173", "Access-Control-Request-Method": "POST"}
        status, response, body = self.call("OPTIONS", "/room/sharp", headers=headers)
        self.assertEqual(status, 204)
        self.assertEqual(body, b"")
        self.assertEqual(response.getheader("Access-Control-Allow-Origin"), "http://127.0.0.1:5173")
        self.assertEqual(response.getheader("Access-Control-Allow-Methods"), "GET, POST, OPTIONS")
        self.assertEqual(response.getheader("Access-Control-Allow-Headers"), "Content-Type")

    def test_preflight_rejects_bad_requests(self):
        good = {"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"}
        self.assertEqual(self.call("OPTIONS", "/room/sharp", headers={"Access-Control-Request-Method": "POST"})[0], 403)
        self.assertEqual(self.call("OPTIONS", "/room/sharp", headers={**good, "Origin": "https://evil.example"})[0], 403)
        self.assertEqual(self.call("OPTIONS", "/room/sharp", headers={**good, "Host": "example.com"})[0], 403)
        self.assertEqual(self.call("OPTIONS", "/room/sharp", headers={**good, "Access-Control-Request-Method": "DELETE"})[0], 403)
        self.assertEqual(self.call("OPTIONS", "/other", headers=good)[0], 404)


class HealthTest(ServerCase):
    engines = room.Engines(sharp_runner, da3_runner, outpaint_runner, "mps")

    def test_reports_engines(self):
        status, response, body = self.call("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(response.getheader("Content-Type"), "application/json")
        self.assertEqual(json.loads(body), {"engines": ["sharp", "da3"], "outpaint": True, "device": "mps"})


class EmptyHealthTest(ServerCase):
    def test_reports_no_engines(self):
        _, _, body = self.call("GET", "/health")
        self.assertEqual(json.loads(body), {"engines": [], "outpaint": False, "device": "cpu"})


class SharpTest(ServerCase):
    engines = room.Engines(sharp_runner, None, outpaint_runner, "cpu")

    def test_returns_splat_ply(self):
        status, response, body = self.post_image()
        self.assertEqual(status, 200)
        self.assertEqual(body, PLY)
        self.assertEqual(response.getheader("Content-Type"), room.BINARY)
        self.assertEqual(response.getheader("X-Room-Format"), "splat-ply")
        self.assertEqual(response.getheader("X-Image-Width"), "640")
        self.assertEqual(response.getheader("X-Image-Height"), "480")
        self.assertEqual(sharp_runner.seen, PNG)

    def test_reads_jpeg_size(self):
        status, response, _ = self.post_image(body=JPEG, kind="image/jpeg")
        self.assertEqual(status, 200)
        self.assertEqual(response.getheader("X-Image-Width"), "720")
        self.assertEqual(response.getheader("X-Image-Height"), "360")

    def test_omits_size_for_unknown_image(self):
        _, response, _ = self.post_image(body=b"raw", kind=room.BINARY)
        self.assertEqual(response.getheader("X-Room-Format"), "splat-ply")
        self.assertIsNone(response.getheader("X-Image-Width"))

    def test_accepts_multipart(self):
        boundary = "xyz"
        body = (
            f"--{boundary}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"a.png\"\r\n"
            "Content-Type: image/png\r\n\r\n"
        ).encode() + PNG + f"\r\n--{boundary}--\r\n".encode()
        status, response, _ = self.post_image(body=body, kind=f"multipart/form-data; boundary={boundary}")
        self.assertEqual(status, 200)
        self.assertEqual(response.getheader("X-Image-Width"), "640")
        self.assertEqual(sharp_runner.seen, PNG)

    def test_rejects_multipart_without_file(self):
        body = b"--xyz--\r\n"
        self.assertEqual(self.post_image(body=body, kind="multipart/form-data; boundary=xyz")[0], 400)
        self.assertEqual(self.post_image(body=b"plain", kind="multipart/form-data")[0], 400)

    def test_runs_outpaint_on_request(self):
        status, _, _ = self.post_image("/room/sharp?outpaint=1&pad=0.25")
        self.assertEqual(status, 200)
        self.assertEqual(outpaint_runner.seen, (PNG, 0.25))
        self.assertEqual(sharp_runner.seen, PNG + b"+")

    def test_skips_outpaint_by_default(self):
        self.post_image("/room/sharp?outpaint=0")
        self.assertEqual(sharp_runner.seen, PNG)

    def test_rejects_bad_options(self):
        for query in ("outpaint=2", "pad=2", "pad=-0.1", "pad=abc", "pad=nan"):
            self.assertEqual(self.post_image(f"/room/sharp?{query}")[0], 400, query)

    def test_rejects_empty_and_oversized_payload(self):
        self.assertEqual(self.post_image(body=b"")[0], 400)
        original = room.MAX_IMAGE_BYTES
        room.MAX_IMAGE_BYTES = 10
        try:
            self.assertEqual(self.post_image(body=b"x" * 11)[0], 400)
        finally:
            room.MAX_IMAGE_BYTES = original

    def test_rejects_bad_headers(self):
        self.assertEqual(self.post_image(kind="text/plain")[0], 415)
        self.assertEqual(self.post_image(kind="application/json")[0], 415)
        self.assertEqual(self.post_image(headers={"Content-Encoding": "gzip"})[0], 400)
        self.assertEqual(self.call("POST", "/room/sharp", None, {"Content-Type": "image/png"})[0], 400)

    def test_rejects_bad_options_before_media_type(self):
        self.assertEqual(self.post_image("/room/sharp?pad=9", kind="text/plain")[0], 415)

    def test_reports_runner_failure(self):
        error = subprocess.CalledProcessError(1, ["sharp"], stderr=b"model failure\n\x1b")
        engines = room.Engines(sharp=Mock(side_effect=error))
        with patch.object(self.server, "engines", engines), self.assertLogs(level="ERROR") as logs:
            status, _, body = self.post_image()
        self.assertEqual(status, 500)
        self.assertEqual(json.loads(body), {"error": "inference failed"})
        self.assertIn("engine=sharp device=cpu", logs.output[0])
        self.assertIn("Traceback", logs.output[0])
        self.assertIn(r"model failure\n\x1b", logs.output[0])

    def test_reports_outpaint_failure(self):
        engines = room.Engines(sharp=sharp_runner, outpaint=failing_runner)
        with patch.object(self.server, "engines", engines), self.assertLogs(level="ERROR") as logs:
            status, _, _ = self.post_image("/room/sharp?outpaint=1")
        self.assertEqual(status, 500)
        self.assertIn("engine=outpaint", logs.output[0])


class MissingSharpTest(ServerCase):
    def test_returns_503_without_engine(self):
        status, response, body = self.post_image()
        self.assertEqual(status, 503)
        self.assertEqual(response.getheader("Content-Type"), "application/json")
        self.assertIn("error", json.loads(body))


class MultiviewTest(ServerCase):
    engines = room.Engines(None, da3_runner, None, "cpu")

    def encode(self, count):
        return [base64.b64encode(PNG + bytes([i])).decode() for i in range(count)]

    def test_returns_points_ply(self):
        for count in (2, 3):
            status, response, body = self.post_frames(self.encode(count))
            self.assertEqual(status, 200)
            self.assertEqual(body, PLY)
            self.assertEqual(response.getheader("X-Room-Format"), "points-ply")
            self.assertEqual(response.getheader("Content-Type"), room.BINARY)
            self.assertEqual(response.getheader("X-Image-Width"), "640")
            self.assertEqual(da3_runner.seen, [PNG + bytes([i]) for i in range(count)])

    def test_rejects_invalid_frame_count(self):
        for count in (0, 1, 4):
            self.assertEqual(self.post_frames(self.encode(count))[0], 400, count)

    def test_rejects_invalid_base64_and_shapes(self):
        self.assertEqual(self.post_frames(["!!!", "@@@"])[0], 400)
        self.assertEqual(self.post_frames([1, 2])[0], 400)
        self.assertEqual(self.post_frames(["", ""])[0], 400)
        self.assertEqual(self.post_frames("abc")[0], 400)
        for payload in (b"not json", b"[]", b'{"other": []}', b"\xff\xfe"):
            self.assertEqual(self.call("POST", "/room/multiview", payload, {"Content-Type": "application/json"})[0], 400)

    def test_rejects_empty_and_wrong_type(self):
        self.assertEqual(self.call("POST", "/room/multiview", b"", {"Content-Type": "application/json"})[0], 400)
        self.assertEqual(self.call("POST", "/room/multiview", b"{}", {"Content-Type": "text/plain"})[0], 415)

    def test_reports_runner_failure(self):
        engines = room.Engines(da3=failing_runner)
        with patch.object(self.server, "engines", engines), self.assertLogs(level="ERROR") as logs:
            status, _, _ = self.post_frames(self.encode(2))
        self.assertEqual(status, 500)
        self.assertIn("engine=da3", logs.output[0])
        self.assertIn("RuntimeError: boom", logs.output[0])


class MissingDa3Test(ServerCase):
    def test_returns_503_without_engine(self):
        status, _, body = self.post_frames([base64.b64encode(PNG).decode()] * 2)
        self.assertEqual(status, 503)
        self.assertIn("error", json.loads(body))


class PlyWriterTest(unittest.TestCase):
    def test_writes_header_and_records(self):
        data = room.write_binary_rgb_ply(POINTS, COLORS)
        head, body = data.split(b"end_header\n", 1)
        self.assertTrue(head.startswith(b"ply\nformat binary_little_endian 1.0\nelement vertex 2\n"))
        self.assertIn(b"property uchar blue", head)
        self.assertEqual(len(body), 2 * 15)
        self.assertEqual(struct.unpack("<fffBBB", body[:15]), (0.0, 0.5, 1.0, 255, 0, 0))
        self.assertEqual(struct.unpack("<fffBBB", body[15:]), (1.0, 2.0, 3.0, 0, 128, 255))

    def test_writes_empty_cloud(self):
        self.assertTrue(room.write_binary_rgb_ply([], []).endswith(b"end_header\n"))


class DeviceTest(unittest.TestCase):
    def test_mps_requires_native_apple_silicon_even_if_explicit(self):
        torch = Mock()
        torch.backends.mps.is_available.return_value = True
        with patch.dict(sys.modules, {"torch": torch}):
            for system, machine in [("Darwin", "x86_64"), ("Linux", "arm64"), ("Linux", "x86_64")]:
                with patch("platform.system", return_value=system), patch("platform.machine", return_value=machine):
                    self.assertEqual(room.detect_device(), "cpu")
                    with self.assertLogs(level="WARNING"):
                        self.assertEqual(room.detect_device("mps"), "cpu")
        torch.backends.mps.is_available.assert_not_called()

    @patch("platform.system", return_value="Darwin")
    @patch("platform.machine", return_value="arm64")
    def test_apple_silicon_requires_available_mps_backend(self, machine, system):
        torch = Mock()
        with patch.dict(sys.modules, {"torch": torch}):
            self.assertEqual(room.detect_device("cpu"), "cpu")
            torch.backends.mps.is_available.assert_not_called()
            torch.backends.mps.is_available.return_value = True
            self.assertEqual(room.detect_device(), "mps")
            self.assertEqual(room.detect_device("mps"), "mps")
            torch.backends.mps.is_available.return_value = False
            self.assertEqual(room.detect_device(), "cpu")
            with self.assertLogs(level="WARNING"):
                self.assertEqual(room.detect_device("mps"), "cpu")
            torch.backends.mps.is_available.side_effect = RuntimeError("broken backend")
            with self.assertLogs(level="ERROR"):
                self.assertEqual(room.detect_device(), "cpu")
        with patch.dict(sys.modules, {"torch": None}):
            self.assertEqual(room.detect_device(), "cpu")

    def test_sharp_predict_forwards_selected_device_and_probes_only_once(self):
        def run(command, **kwargs):
            if "--help" in command:
                return subprocess.CompletedProcess(command, 0, b"  --device TEXT  Device to run on.", b"")
            (Path(command[command.index("-o") + 1]) / "room.ply").write_bytes(PLY)
            return subprocess.CompletedProcess(command, 0, b"", b"")

        self.addCleanup(room.sharp_supports_device.cache_clear)
        with patch.object(room, "sharp_executable", return_value="/venv/bin/sharp"), patch(
            "subprocess.run", side_effect=run
        ) as invoke:
            for device in ["cpu", "mps"]:
                with patch.object(room, "detect_device", return_value=device):
                    engines = room.detect_engines(device)
                self.assertEqual(engines.sharp(PNG), PLY)
                self.assertEqual(invoke.call_args.args[0][-2:], ["--device", device])
            self.assertEqual(invoke.call_args_list[0].args[0], ["/venv/bin/sharp", "predict", "--help"])
            self.assertEqual(invoke.call_count, 3)

    def test_legacy_sharp_cannot_auto_select_mps_on_mac(self):
        with patch("platform.system", return_value="Darwin"), patch.object(
            room, "sharp_supports_device", return_value=False
        ), patch("subprocess.run") as run:
            with self.assertRaisesRegex(RuntimeError, "--device"):
                room.run_sharp(PNG)
            run.assert_not_called()

    def test_da3_bypasses_cuda_probe_and_autocast_without_patching_torch(self):
        class DepthAnything3:
            @classmethod
            def from_pretrained(cls, name):
                return cls()

            def to(self, **kwargs):
                self.options = kwargs
                return self

            def eval(self):
                return self

            def forward(self, *args, **kwargs):
                raise AssertionError("CUDA precision probe on CPU")

            def model(self, image, **kwargs):
                return image, kwargs

        torch = Mock()
        torch.inference_mode.return_value = lambda function: function
        api = SimpleNamespace(DepthAnything3=DepthAnything3)
        self.addCleanup(room.load_da3.cache_clear)
        with patch.dict(sys.modules, {"torch": torch, "depth_anything_3.api": api}):
            model = room.load_da3("cpu")
            self.assertEqual(model.options, {"device": "cpu", "dtype": torch.float32})
            self.assertEqual(model.forward("image", infer_gs=False), ("image", {"infer_gs": False}))
        torch.inference_mode.assert_called_once()
        torch.autocast.assert_not_called()
        torch.cuda.is_bf16_supported.assert_not_called()


class HelperTest(unittest.TestCase):
    def test_reads_image_sizes(self):
        self.assertEqual(room.image_size(PNG), (640, 480))
        self.assertEqual(room.image_size(JPEG), (720, 360))
        self.assertIsNone(room.image_size(b"junk"))
        self.assertIsNone(room.image_size(b"\xff\xd8\xff\xe0\x00\x02"))

    def test_picks_image_extension(self):
        self.assertEqual(room.image_extension(PNG), ".png")
        self.assertEqual(room.image_extension(JPEG), ".jpg")

    def test_detection_never_raises(self):
        self.assertIn(room.detect_device(), ("mps", "cpu"))
        self.assertIsInstance(room.detect_sharp(), bool)
        self.assertIsInstance(room.detect_da3(), bool)
        self.assertFalse(room.module_available("not_a_real_module_name"))
        self.assertFalse(room.module_available(""))

    def test_detect_engines_matches_detection(self):
        engines = room.detect_engines()
        self.assertEqual(engines.sharp is not None, room.detect_sharp())
        self.assertEqual(engines.da3 is not None, room.detect_da3())
        self.assertIsNone(engines.outpaint)

    def test_builds_sharp_command(self):
        command = room.sharp_command()
        self.assertIsInstance(command, list)
        self.assertTrue(command)


try:
    import numpy as np
except ImportError:
    np = None


@unittest.skipIf(np is None, "numpy is not installed")
class FuseTest(unittest.TestCase):
    def test_moves_second_frame_into_first_frame_space(self):
        depth = np.full((2, 4, 4), 2.0)
        intrinsics = np.array([[[1.0, 0, 2], [0, 1.0, 2], [0, 0, 1]]] * 2)
        shift = np.array([[1.0, 0, 0, -1.0], [0, 1.0, 0, 0], [0, 0, 1.0, 0]])
        extrinsics = np.stack([np.eye(4)[:3], shift])
        images = np.full((2, 4, 4, 3), 7, dtype=np.uint8)
        points, colors = room.fuse_frames(depth, intrinsics, extrinsics, images)
        self.assertEqual(points.shape, (32, 3))
        self.assertEqual(colors.shape, (32, 3))
        self.assertAlmostEqual(points[:16, 0].min(), -4.0)
        self.assertAlmostEqual(points[16:, 0].min(), -3.0)
        self.assertTrue((colors == 7).all())

    def test_drops_invalid_depth_and_subsamples(self):
        depth = np.zeros((2, 8, 8))
        depth[:, 0, 0] = 1.0
        intrinsics = np.array([[[1.0, 0, 4], [0, 1.0, 4], [0, 0, 1]]] * 2)
        extrinsics = np.stack([np.eye(4)] * 2)
        images = np.zeros((2, 8, 8, 3), dtype=np.uint8)
        points, _ = room.fuse_frames(depth, intrinsics, extrinsics, images, limit=32)
        self.assertEqual(points.shape, (2, 3))


if __name__ == "__main__":
    unittest.main()
