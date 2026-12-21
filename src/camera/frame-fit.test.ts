import { afterEach, expect, it, vi } from "vitest";
import { fitSize, frameFitter } from "./frame-fit";

const drawImage = vi.fn();

class Surface {
  width: number;
  height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext() {
    return { drawImage };
  }
}

class Blind {
  getContext() {
    return null;
  }
}

const frame = (width: number, height: number) =>
  ({ displayWidth: width, displayHeight: height }) as VideoFrame;
const bitmap = (width: number, height: number) =>
  ({ width, height }) as ImageBitmap;

afterEach(() => {
  vi.unstubAllGlobals();
  drawImage.mockClear();
});

it("keeps aspect ratio and never upscales", () => {
  expect(fitSize(1280, 720)).toEqual({ width: 640, height: 360 });
  expect(fitSize(1920, 1080)).toEqual({ width: 640, height: 360 });
  expect(fitSize(1000, 1000)).toEqual({ width: 360, height: 360 });
  expect(fitSize(1280, 960)).toEqual({ width: 480, height: 360 });
  expect(fitSize(640, 360)).toEqual({ width: 640, height: 360 });
  expect(fitSize(320, 240)).toEqual({ width: 320, height: 240 });
});

it("draws large frames and bitmaps once on one reused surface", () => {
  vi.stubGlobal("OffscreenCanvas", Surface);
  const fit = frameFitter();
  const first = frame(1280, 720);
  const out = fit(first);
  expect(out).toMatchObject({ width: 640, height: 360 });
  expect(drawImage).toHaveBeenLastCalledWith(first, 0, 0, 640, 360);
  const second = bitmap(1280, 960);
  const again = fit(second);
  expect(again).toBe(out);
  expect(again).toMatchObject({ width: 480, height: 360 });
  expect(drawImage).toHaveBeenLastCalledWith(second, 0, 0, 480, 360);
});

it("returns small frames unchanged", () => {
  vi.stubGlobal("OffscreenCanvas", Surface);
  const fit = frameFitter();
  const small = frame(640, 360);
  expect(fit(small)).toBe(small);
  const tiny = bitmap(320, 240);
  expect(fit(tiny)).toBe(tiny);
  expect(fit(bitmap(0, 0))).toBeDefined();
  expect(drawImage).not.toHaveBeenCalled();
});

it("falls back to the original frame without a 2D context", () => {
  vi.stubGlobal("OffscreenCanvas", Blind);
  const large = frame(1280, 720);
  expect(frameFitter()(large)).toBe(large);
});

it("falls back to the original frame without OffscreenCanvas", () => {
  vi.stubGlobal("OffscreenCanvas", undefined);
  const large = bitmap(1280, 720);
  expect(frameFitter()(large)).toBe(large);
});
