import base64
import http.client
import json
import struct
import sys
import tempfile
import threading
import unittest
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import local_vision_models as server_module
from local_vision_models import Image, VisionServer


class FakeMirage:
    name = "fake-mirage"
    available = True
    reason = ""

    def __init__(self, reply=None, fail=False):
        self.seen = []
        self.fail = fail
        self.reply = reply if reply is not None else {
            "hands": [{"box": [0.0, 0.0, 0.5, 0.5], "confidence": 0.9}, {"box": "bad"}],
            "handCount": 9,
            "keyboardOcclusion": 0.25,
            "activeZoneConfidence": 2.0,
            "description": "a living room with a cat",
        }

    def analyze(self, image):
        self.seen.append(image)
        if self.fail:
            raise RuntimeError("boom")
        return self.reply


class FakeWilor:
    name = "fake-wilor"
    available = True
    reason = ""

    def __init__(self, hands=None, fail=False):
        self.fail = fail
        self.hands = hands if hands is not None else [
            {"handedness": "Left", "confidence": 0.8, "joints": [[i, 2.0 * i, -i] for i in range(21)], "extra": 1},
            {"handedness": "Both", "confidence": 0.8, "joints": [[0, 0, 0]] * 21},
            {"handedness": "Right", "confidence": 0.8, "joints": [[0, 0, 0]] * 20},
        ]

    def predict(self, image):
        if self.fail:
            raise RuntimeError("boom")
        return self.hands


class Missing:
    name = "missing"
    available = False
    reason = "not installed"


def rgba(width, height):
    return bytes((x + y) % 256 for y in range(height) for x in range(width) for _ in range(4))


def frame_payload(width=4, height=4, **extra):
    payload = {"width": width, "height": height, "rgba": base64.b64encode(rgba(width, height)).decode()}
    payload.update(extra)
    return payload


class ServerCase(unittest.TestCase):
    mirage = None
    wilor = None

    def setUp(self):
        self.mirage = self.mirage or Missing()
        self.wilor = self.wilor or Missing()
        self.server = VisionServer(("127.0.0.1", 0), self.mirage, self.wilor)
        self.port = self.server.server_address[1]
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def call(self, method, path, body=None, headers=None, host=None):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.putrequest(method, path, skip_host=True)
        connection.putheader("Host", host or f"127.0.0.1:{self.port}")
        for name, value in (headers or {}).items():
            connection.putheader(name, value)
        if body is not None:
            connection.putheader("Content-Length", str(len(body)))
        connection.endheaders(body)
        response = connection.getresponse()
        data = response.read()
        connection.close()
        return response, data

    def post_json(self, path, payload, headers=None):
        body = json.dumps(payload).encode()
        merged = {"Content-Type": "application/json"}
        merged.update(headers or {})
        return self.call("POST", path, body, merged)


class HealthTest(ServerCase):
    def test_reports_both_models(self):
        response, data = self.call("GET", "/health")
        self.assertEqual(response.status, 200)
        body = json.loads(data)
        self.assertEqual(body["status"], "ok")
        self.assertEqual(body["mirage"], {"available": False, "backend": "missing", "reason": "not installed"})
        self.assertEqual(body["wilor"]["available"], False)

    def test_unknown_path_is_not_found(self):
        self.assertEqual(self.call("GET", "/other")[0].status, 404)
        self.assertEqual(self.post_json("/other", {})[0].status, 404)


class ReadyHealthTest(ServerCase):
    mirage = FakeMirage()
    wilor = FakeWilor()

    def test_reports_available_models(self):
        body = json.loads(self.call("GET", "/health")[1])
        self.assertTrue(body["mirage"]["available"])
        self.assertEqual(body["wilor"]["backend"], "fake-wilor")


class CorsTest(ServerCase):
    def test_allows_loopback_and_github_pages_origins(self):
        for origin in (
            "http://localhost:5173",
            "http://127.0.0.1:4173",
            "http://localhost",
            "https://learner.github.io",
        ):
            response, _ = self.call("GET", "/health", headers={"Origin": origin})
            self.assertEqual(response.status, 200, origin)
            self.assertEqual(response.getheader("Access-Control-Allow-Origin"), origin)
            self.assertEqual(response.getheader("Vary"), "Origin")

    def test_rejects_other_origins(self):
        for origin in (
            "https://evil.example",
            "http://learner.github.io",
            "https://github.io.evil.example",
            "http://localhost:99999",
            "http://localhost.evil.example",
            "null",
        ):
            response, _ = self.call("GET", "/health", headers={"Origin": origin})
            self.assertEqual(response.status, 403, origin)

    def test_rejects_a_repeated_origin(self):
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.putrequest("GET", "/health", skip_host=True)
        connection.putheader("Host", f"127.0.0.1:{self.port}")
        connection.putheader("Origin", "http://localhost:1")
        connection.putheader("Origin", "http://localhost:2")
        connection.endheaders()
        self.assertEqual(connection.getresponse().status, 403)

    def test_rejects_other_hosts(self):
        for host in ("evil.example", "127.0.0.1:1", "localhost.evil.example"):
            self.assertEqual(self.call("GET", "/health", host=host)[0].status, 403, host)

    def test_answers_preflight_for_get_and_post(self):
        for path, method in (("/health", "GET"), ("/mirage", "POST"), ("/wilor", "POST")):
            response, _ = self.call(
                "OPTIONS",
                path,
                headers={"Origin": "https://learner.github.io", "Access-Control-Request-Method": method},
            )
            self.assertEqual(response.status, 204, path)
            self.assertEqual(response.getheader("Access-Control-Allow-Methods"), "GET, POST")
            self.assertEqual(response.getheader("Access-Control-Allow-Headers"), "Content-Type")
            self.assertEqual(response.getheader("Access-Control-Allow-Private-Network"), "true")

    def test_rejects_bad_preflights(self):
        origin = {"Origin": "http://localhost:5173"}
        self.assertEqual(self.call("OPTIONS", "/mirage")[0].status, 403)
        self.assertEqual(self.call("OPTIONS", "/mirage", headers={**origin, "Access-Control-Request-Method": "GET"})[0].status, 403)
        self.assertEqual(self.call("OPTIONS", "/other", headers=origin)[0].status, 403)
        evil = {"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"}
        self.assertEqual(self.call("OPTIONS", "/mirage", headers=evil)[0].status, 403)
        self.assertEqual(self.call("OPTIONS", "/mirage", headers={**origin, "Access-Control-Request-Method": "POST"}, host="evil.example")[0].status, 403)


class UnavailableTest(ServerCase):
    def test_mirage_answers_with_a_structured_status(self):
        response, data = self.post_json("/mirage", frame_payload())
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(data), {"available": False, "reason": "not installed"})

    def test_wilor_answers_with_a_structured_status(self):
        response, data = self.post_json("/wilor", frame_payload())
        self.assertEqual(response.status, 200)
        self.assertEqual(json.loads(data), {"available": False, "reason": "not installed"})


class MirageTest(ServerCase):
    mirage = FakeMirage()

    def test_crops_to_the_region_and_keeps_only_the_piano_schema(self):
        response, data = self.post_json("/mirage", frame_payload(8, 8, roi=[0.25, 0.5, 0.5, 0.25]))
        self.assertEqual(response.status, 200)
        image = self.mirage.seen[-1]
        self.assertEqual((image.width, image.height), (4, 2))
        self.assertEqual(len(image.rgba), 4 * 2 * 4)
        body = json.loads(data)
        self.assertEqual(sorted(body), ["activeZoneConfidence", "available", "handCount", "hands", "keyboardOcclusion"])
        self.assertEqual(body["handCount"], 1)
        self.assertEqual(body["activeZoneConfidence"], 1.0)
        self.assertEqual(body["keyboardOcclusion"], 0.25)
        self.assertEqual(sorted(body["hands"][0]), ["box", "confidence"])
        box = body["hands"][0]["box"]
        for got, want in zip(box, [0.25, 0.5, 0.25, 0.125]):
            self.assertAlmostEqual(got, want)

    def test_sends_the_full_frame_without_a_region(self):
        self.post_json("/mirage", frame_payload(6, 3))
        image = self.mirage.seen[-1]
        self.assertEqual((image.width, image.height), (6, 3))

    def test_accepts_a_raw_frame(self):
        body = rgba(259, 147)
        response, data = self.call("POST", "/mirage", body, {"Content-Type": "application/octet-stream"})
        self.assertEqual(response.status, 200)
        self.assertTrue(json.loads(data)["available"])
        self.assertEqual(self.mirage.seen[-1].width, 259)

    def test_rejects_bad_payloads(self):
        bad = [
            [],
            {"width": 0, "height": 4, "rgba": ""},
            {"width": 4, "height": 4, "rgba": "!!!"},
            {"width": 4, "height": 4, "rgba": 5},
            {"width": 4, "height": 4, "rgba": base64.b64encode(b"short").decode()},
            {"width": True, "height": 4, "rgba": ""},
            frame_payload(roi=[0, 0, 2, 1]),
            frame_payload(roi=[0, 0, 0, 1]),
            frame_payload(roi=[0, 0, 1]),
            frame_payload(roi="x"),
            frame_payload(roi=[0, 0, "a", 1]),
        ]
        for payload in bad:
            self.assertEqual(self.post_json("/mirage", payload)[0].status, 400, payload)

    def test_rejects_bad_requests(self):
        self.assertEqual(self.call("POST", "/mirage", b"{", {"Content-Type": "application/json"})[0].status, 400)
        self.assertEqual(self.call("POST", "/mirage", b"x", {"Content-Type": "text/plain"})[0].status, 415)
        self.assertEqual(self.call("POST", "/mirage", b"x", {"Content-Type": "application/octet-stream"})[0].status, 400)
        self.assertEqual(self.call("POST", "/mirage", None, {"Content-Type": "application/json"})[0].status, 400)
        self.assertEqual(self.call("POST", "/mirage", b"{}", {"Content-Type": "application/json", "Content-Encoding": "gzip"})[0].status, 415)
        self.assertEqual(self.call("POST", "/mirage", b"{}", {"Content-Type": "application/json", "Transfer-Encoding": "chunked"})[0].status, 400)
        big = {"Content-Type": "application/json", "Content-Length": str(server_module.MAX_BODY + 1), "Origin": "http://localhost:1"}
        connection = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        connection.putrequest("POST", "/mirage", skip_host=True)
        connection.putheader("Host", f"127.0.0.1:{self.port}")
        for name, value in big.items():
            connection.putheader(name, value)
        connection.endheaders()
        self.assertEqual(connection.getresponse().status, 400)

    def test_rejects_a_post_from_another_origin(self):
        response, _ = self.post_json("/mirage", frame_payload(), {"Origin": "https://evil.example"})
        self.assertEqual(response.status, 403)


class MirageFailureTest(ServerCase):
    mirage = FakeMirage(fail=True)
    wilor = FakeWilor(fail=True)

    def test_reports_a_failed_backend_as_unavailable(self):
        body = json.loads(self.post_json("/mirage", frame_payload())[1])
        self.assertEqual(body, {"available": False, "reason": "mirage failed to run"})
        body = json.loads(self.post_json("/wilor", frame_payload())[1])
        self.assertEqual(body, {"available": False, "reason": "wilor-mini failed to run"})


class WilorTest(ServerCase):
    wilor = FakeWilor()

    def test_returns_only_valid_hands_with_21_joints(self):
        response, data = self.post_json("/wilor", frame_payload())
        self.assertEqual(response.status, 200)
        body = json.loads(data)
        self.assertEqual(body["available"], True)
        self.assertEqual(len(body["hands"]), 1)
        hand = body["hands"][0]
        self.assertEqual(sorted(hand), ["confidence", "handedness", "joints"])
        self.assertEqual(hand["handedness"], "Left")
        self.assertEqual(len(hand["joints"]), 21)
        self.assertEqual(hand["joints"][2], [2.0, 4.0, -2.0])


class HelperTest(unittest.TestCase):
    def test_png_has_a_valid_header_and_pixels(self):
        data = server_module.png_bytes(Image(2, 1, bytes(range(8))))
        self.assertTrue(data.startswith(b"\x89PNG\r\n\x1a\n"))
        length = struct.unpack(">I", data[8:12])[0]
        self.assertEqual(data[12:16], b"IHDR")
        self.assertEqual(struct.unpack(">II", data[16:24]), (2, 1))
        offset = 20 + length
        idat = struct.unpack(">I", data[offset : offset + 4])[0]
        self.assertEqual(zlib.decompress(data[offset + 8 : offset + 8 + idat]), b"\x00" + bytes(range(8)))

    def test_crop_without_region_returns_the_image(self):
        image = Image(2, 2, bytes(16))
        self.assertIs(server_module.crop(image, None), image)

    def test_crop_keeps_at_least_one_pixel(self):
        image = Image(4, 4, rgba(4, 4))
        cropped = server_module.crop(image, (0.99, 0.99, 0.0001, 0.0001))
        self.assertEqual((cropped.width, cropped.height), (1, 1))

    def test_restrict_mirage_without_a_dict_is_empty(self):
        result = server_module.restrict_mirage("x", None)
        self.assertEqual(result["handCount"], 0)
        self.assertEqual(result["hands"], [])
        self.assertEqual(server_module.restrict_mirage({"hands": "x"}, None)["hands"], [])

    def test_wilor_hands_reads_the_package_output(self):
        points = [[0.001 * i, 0.0, 0.0] for i in range(21)]
        output = {"is_right": True, "wilor_preds": {"pred_keypoints_3d": [points]}}
        hands = server_module.wilor_hands([output, {**output, "is_right": False, "confidence": 0.7}])
        self.assertEqual(hands[0]["handedness"], "Right")
        self.assertEqual(hands[0]["confidence"], server_module.DEFAULT_WILOR_CONFIDENCE)
        self.assertEqual(hands[1]["handedness"], "Left")
        self.assertEqual(hands[1]["confidence"], 0.7)
        self.assertAlmostEqual(hands[0]["joints"][3][0], 3.0)

    def test_command_line_fills_the_template(self):
        argv = server_module.command_line("tool --image {image} --prompt {task}", "a.png", "do it")
        self.assertEqual(argv, ["tool", "--image", "a.png", "--prompt", "do it"])

    def test_missing_mirage_binary_is_unavailable(self):
        backend = server_module.MirageLens("definitely-not-installed-tool {image} {task}")
        self.assertFalse(backend.available)
        self.assertEqual(backend.reason, "mirage-lens is not installed")

    def test_mirage_lens_runs_the_command_with_the_piano_task(self):
        with tempfile.TemporaryDirectory() as folder:
            script = Path(folder) / "tool.py"
            script.write_text(
                "import json, sys\n"
                "from pathlib import Path\n"
                "assert Path(sys.argv[1]).read_bytes().startswith(b'\\x89PNG')\n"
                "print(json.dumps({'task': sys.argv[2]}))\n"
            )
            backend = server_module.MirageLens(f"{sys.executable} {script} {{image}} {{task}}")
            self.assertTrue(backend.available)
            self.assertEqual(backend.reason, "")
            self.assertEqual(backend.analyze(Image(1, 1, bytes(4))), {"task": server_module.PIANO_TASK})

    def test_missing_wilor_package_is_unavailable(self):
        backend = server_module.WilorMini()
        if not backend.available:
            self.assertEqual(backend.reason, "wilor-mini is not installed")
        else:
            self.assertEqual(backend.reason, "")


if __name__ == "__main__":
    unittest.main()
