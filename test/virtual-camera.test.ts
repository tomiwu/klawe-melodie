import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  encodeY4m,
  lumaPlane,
  writeVirtualCamera,
  y4mHeader,
} from "../e2e/virtual-camera";

it("paints the dark pixels on a white plane", () => {
  const plane = lumaPlane(4, 2, [1, 6]);
  expect(plane[0]).toBe(235);
  expect(plane[1]).toBe(16);
  expect(plane[6]).toBe(16);
});

it("writes a header with the size and the frame rate", () => {
  expect(y4mHeader(8, 4, 15)).toBe("YUV4MPEG2 W8 H4 F15:1 Ip A1:1 C420jpeg\n");
});

it("encodes whole 4:2:0 frames", () => {
  const data = encodeY4m(4, 2, [0], 3);
  const header = y4mHeader(4, 2).length;
  expect(data.length).toBe(header + 3 * ("FRAME\n".length + 8 + 2 + 2));
});

it("saves the camera video in the temporary directory", () => {
  const path = writeVirtualCamera();
  expect(readFileSync(path).subarray(0, 9).toString()).toBe("YUV4MPEG2");
});
