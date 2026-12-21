import json
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from io import BytesIO
from threading import Lock, Thread
from unittest.mock import Mock

import numpy as np

if __package__:
    from .local_depth import BINARY, DepthHandler, dimensions, model_size, side_limit
else:
    from local_depth import BINARY, DepthHandler, dimensions, model_size, side_limit


class Session:
    def run(self, outputs, inputs):
        self.shape = inputs["pixel_values"].shape
        return [np.ones((1, *self.shape[2:]), dtype=np.float32)]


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
            ("/depth", 259 * 147, (1, 3, 140, 252)),
            ("/depth?width=120&height=80", 120 * 80, (1, 3, 84, 126)),
            ("/depth?width=76&height=74", 76 * 74, (1, 3, 70, 70)),
            ("/depth?width=518&height=294", 518 * 294, (1, 3, 140, 252)),
        ]:
            status, body = self.post(path, size * 4)
            self.assertEqual(status, 200)
            self.assertEqual(self.session.shape, shape)
            self.assertEqual(len(body), size * 4)
            np.testing.assert_allclose(np.frombuffer(body, "<f4"), 1, atol=1e-6)

    def test_max_side_option(self):
        self.server.max_side = 126
        status, _ = self.post("/depth", 259 * 147 * 4)
        self.assertEqual(status, 200)
        self.assertEqual(self.session.shape, (1, 3, 70, 126))

    def test_model_size_keeps_aspect_and_never_exceeds_limit(self):
        self.assertEqual((model_size(259, 259), model_size(147, 259)), (252, 140))
        self.assertEqual((model_size(14, 518), model_size(518, 518)), (14, 252))
        self.assertEqual(model_size(100, 100, 98), 98)
        self.assertEqual(model_size(40, 40), 42)
        self.assertEqual(side_limit("255"), 252)
        self.assertEqual(side_limit("3"), 14)

    def test_health(self):
        headers = {"Host": "127.0.0.1:8765", "Origin": "http://localhost:5173"}
        self.connection.request("GET", "/health", headers=headers)
        response = self.connection.getresponse()
        self.assertEqual(response.status, 200)
        self.assertEqual(response.getheader("Access-Control-Allow-Origin"), "http://localhost:5173")
        self.assertEqual(response.getheader("Content-Type"), "application/json")
        self.assertEqual(json.loads(response.read()), {"status": "ok", "max_side": 252})
        self.server.max_side = 126
        self.connection.request("GET", "/health", headers={"Host": "localhost:8765"})
        response = self.connection.getresponse()
        self.assertIsNone(response.getheader("Access-Control-Allow-Origin"))
        self.assertEqual(json.loads(response.read())["max_side"], 126)

    def test_health_rejects_foreign_hosts_origins_and_paths(self):
        for path, headers, status in [
            ("/health", {"Host": "example.com"}, 403),
            ("/health", {"Host": "127.0.0.1:8765", "Origin": "https://example.com"}, 403),
            ("/depth", {"Host": "127.0.0.1:8765"}, 404),
            ("/other", {"Host": "127.0.0.1:8765"}, 404),
        ]:
            self.connection.request("GET", path, headers=headers)
            response = self.connection.getresponse()
            response.read()
            self.assertEqual(response.status, status)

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
