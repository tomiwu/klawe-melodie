import { afterEach, expect, it, vi } from "vitest";
import { fitSize, frameFitter, sizeOf } from "./frame-fit";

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
  const { image: out, size } = fit(first);
  expect(size).toEqual({ width: 640, height: 360 });
  expect(out).toMatchObject({ width: 640, height: 360 });
  expect(drawImage).toHaveBeenLastCalledWith(first, 0, 0, 640, 360);
  const second = bitmap(1280, 960);
  const { image: again, size: next } = fit(second);
  expect(next).toEqual({ width: 480, height: 360 });
  expect(again).toBe(out);
  expect(again).toMatchObject({ width: 480, height: 360 });
  expect(drawImage).toHaveBeenLastCalledWith(second, 0, 0, 480, 360);
});

it("returns small frames unchanged", () => {
  vi.stubGlobal("OffscreenCanvas", Surface);
  const fit = frameFitter();
  const small = frame(640, 360);
  expect(fit(small)).toEqual({
    image: small,
    size: { width: 640, height: 360 },
  });
  const tiny = bitmap(320, 240);
  expect(fit(tiny).image).toBe(tiny);
  expect(fit(bitmap(0, 0)).size).toEqual({ width: 0, height: 0 });
  expect(drawImage).not.toHaveBeenCalled();
});

it("falls back to the original frame without a 2D context", () => {
  vi.stubGlobal("OffscreenCanvas", Blind);
  const large = frame(1280, 720);
  expect(frameFitter()(large)).toEqual({
    image: large,
    size: { width: 1280, height: 720 },
  });
});

it("falls back to the original frame without OffscreenCanvas", () => {
  vi.stubGlobal("OffscreenCanvas", undefined);
  const large = bitmap(1280, 720);
  expect(frameFitter()(large).image).toBe(large);
});

const coded = (width: number, height: number) =>
  ({ codedWidth: width, codedHeight: height }) as VideoFrame;

it("measures video frames without width and height", () => {
  expect(sizeOf({ displayWidth: 1280, displayHeight: 720 })).toEqual({
    width: 1280,
    height: 720,
  });
  expect(sizeOf({ codedWidth: 1920, codedHeight: 1080 })).toEqual({
    width: 1920,
    height: 1080,
  });
  expect(
    sizeOf({
      displayWidth: 0,
      displayHeight: 0,
      codedWidth: 1280,
      codedHeight: 720,
    }),
  ).toEqual({ width: 1280, height: 720 });
  expect(sizeOf({})).toEqual({ width: 0, height: 0 });
});

it("downscales a video frame that has only coded dimensions", () => {
  vi.stubGlobal("OffscreenCanvas", Surface);
  const source = coded(1920, 1080);
  const { image, size } = frameFitter()(source);
  expect(size).toEqual({ width: 640, height: 360 });
  expect(image).toMatchObject({ width: 640, height: 360 });
  expect(drawImage).toHaveBeenCalledWith(source, 0, 0, 640, 360);
});

it("downscales a video frame whose display size is zero", () => {
  vi.stubGlobal("OffscreenCanvas", Surface);
  const source = {
    displayWidth: 0,
    displayHeight: 0,
    codedWidth: 1280,
    codedHeight: 720,
  } as VideoFrame;
  expect(frameFitter()(source).size).toEqual({ width: 640, height: 360 });
});
