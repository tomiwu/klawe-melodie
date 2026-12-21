import argparse
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort

from local_depth import HEIGHT, WIDTH, predict


def main():
    parser = argparse.ArgumentParser(description="Make the debug depth fixture from the player view.")
    parser.add_argument("--model", required=True)
    parser.add_argument("screenshot")
    args = parser.parse_args()
    image = cv2.imread(args.screenshot)
    if image is None or image.shape[:2] != (720, 1280):
        parser.error("Use the 1280 by 720 viewpoint-player.png screenshot.")
    crop = image[310:604, 490:1008]
    rgb = cv2.resize(crop, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)
    rgba = cv2.cvtColor(rgb, cv2.COLOR_BGR2RGBA)
    session = ort.InferenceSession(args.model, providers=["CPUExecutionProvider"])
    depth = np.frombuffer(predict(session, rgba.tobytes()), dtype="<f4")
    if not np.isfinite(depth).all() or np.ptp(depth) <= 0:
        raise ValueError("Invalid depth output")
    data = np.rint((depth - depth.min()) * 255 / np.ptp(depth)).astype(np.uint8)
    target = Path(__file__).resolve().parents[1] / "src/play3d/depth-fixture.bin"
    target.write_bytes(data.tobytes())


if __name__ == "__main__":
    main()
