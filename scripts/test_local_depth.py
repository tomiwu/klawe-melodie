import json
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from threading import Lock, Thread
from types import SimpleNamespace
from unittest.mock import Mock, patch

import numpy as np

if __package__:
    from .local_depth import BINARY, DepthHandler, dimensions, load_session, predict
else:
    from local_depth import BINARY, DepthHandler, dimensions, load_session, predict


class Session:
    def run(self, outputs, inputs):
        self.shape = inputs["pixel_values"].shape
        return [np.ones((1, *self.shape[2:]), dtype=np.float32)]


class CoreMLTest(unittest.TestCase):
    def load(self, output, path="depth.mlpackage"):
        size = SimpleNamespace(width=518, height=392)
        source = SimpleNamespace(name="image", type=SimpleNamespace(imageType=size))
        target = SimpleNamespace(name="depth")
        model = Mock()
        model.get_spec.return_value.description = SimpleNamespace(input=[source], output=[target])
        model.predict.return_value = {"depth": output}
        coreml = Mock(ComputeUnit={"CPU_AND_NE": "ne"})
        coreml.models.MLModel.return_value = model
        pillow = SimpleNamespace(Image=SimpleNamespace(fromarray=lambda pixels: pixels))
        with patch.dict("sys.modules", {"coremltools": coreml, "PIL": pillow}):
            session = load_session(path, "cpu_and_ne")
        coreml.models.MLModel.assert_called_once_with(path, compute_units="ne")
        return session, model

    def test_mlpackage_prediction(self):
        ramp = np.repeat(np.linspace(0, 1, 392, dtype=np.float16)[:, None], 518, axis=1)
        frame = np.full((80, 120, 4), (10, 20, 30, 255), np.uint8).tobytes()
        for output in (ramp, ramp[None]):
            session, model = self.load(output)
            depth = np.frombuffer(predict(session, frame, 120, 80), "<f4").reshape(80, 120)
            pixels = model.predict.call_args.args[0]["image"]
            self.assertEqual((pixels.shape, pixels.dtype), ((392, 518, 3), np.uint8))
            self.assertEqual(pixels[0, 0].tolist(), [10, 20, 30])
            self.assertTrue((np.diff(depth[:, 0]) > 0).all())
            np.testing.assert_allclose(depth, np.repeat(depth[:, :1], 120, axis=1), atol=1e-6)

    def test_mlpackage_directory_path(self):
        self.load(np.ones((392, 518)), "models/depth.mlpackage/")


class DepthTest(unittest.TestCase):
    def setUp(self):
        self.server = server = ThreadingHTTPServer(("127.0.0.1", 0), DepthHandler)
        self.session = server.session = Session()
        server.inference_lock = Lock()
        thread = Thread(target=server.serve_forever, args=(0.01,))
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.connection = HTTPConnection(*server.server_address, timeout=3)
        self.addCleanup(self.connection.close)

    def post(self, path, size):
        headers = {"Host": "127.0.0.1:8765", "Content-Type": BINARY}
        self.connection.request("POST", path, bytes(size), headers)
        response = self.connection.getresponse()
        return response.status, response.read()

    def test_full_frame_and_crop(self):
        for path, size, shape in [
            ("/depth", 259 * 147, (1, 3, 294, 518)),
            ("/depth?width=120&height=80", 120 * 80, (1, 3, 154, 238)),
            ("/depth?width=76&height=74", 76 * 74, (1, 3, 154, 154)),
        ]:
            status, body = self.post(path, size * 4)
            self.assertEqual(status, 200)
            self.assertEqual(self.session.shape, shape)
            self.assertEqual(len(body), size * 4)
            np.testing.assert_allclose(np.frombuffer(body, "<f4"), 1, atol=1e-6)

    def test_loopback_origin(self):
        origin = "http://127.0.0.1:5174"
        headers = {"Host": "127.0.0.1:8765", "Content-Type": BINARY, "Origin": origin}
        self.connection.request("POST", "/depth?width=14&height=14", bytes(784), headers)
        response = self.connection.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], origin)
        self.assertEqual(len(response.read()), 784)

    def test_dimension_limits(self):
        self.assertEqual(dimensions("width=14&height=14"), (14, 14))
        self.assertEqual(dimensions("height=294&width=518"), (518, 294))
        for query in [
            "width=13&height=14",
            "width=14&height=295",
            "width=519&height=14",
            "width=14&height=13",
            "width=14",
            "width=14&width=14",
            "width=14&height=14&height=14",
            "width=14&height=x",
        ]:
            self.assertEqual(self.post(f"/depth?{query}", 14 * 14 * 4)[0], 400)

    def test_body_length(self):
        for size in (0, 783, 785):
            self.assertEqual(self.post("/depth?width=14&height=14", size)[0], 400)

    def test_logs_one_crop_result_without_pixels(self):
        request = Mock()
        request.makefile.return_value = BytesIO(
            b"POST /depth?width=14&height=14 HTTP/1.0\r\nHost: 127.0.0.1:8765\r\n"
            b"Content-Type: application/octet-stream\r\nContent-Length: 784\r\n\r\n" + bytes(784)
        )
        with self.assertLogs(level="INFO") as logs:
            DepthHandler(request, ("127.0.0.1", 0), self.server)
        record, = logs.records
        data = json.loads(record.getMessage())
        self.assertGreaterEqual(data.pop("ms"), 0)
        self.assertEqual(data, {"kind": "depth", "mode": "crop", "pointCount": 196, "status": "ok"})


if __name__ == "__main__":
    unittest.main()
