import { expect, it } from "vitest";
import { stableFrames } from "../world/environment-cloud";
import { depthHeight, depthWidth } from "./depth";
import {
  cropRaster,
  depthScheduler,
  mergeDepth,
  normalizedRoi,
} from "./depth-roi";
import type { HandFrame } from "./types";

const width = depthWidth;
const height = depthHeight;
const size = width * height;
const image = Array.from({ length: 21 }, () => ({ x: 0.36, y: 0.4, z: 0 }));
image[0] = { x: 0.36, y: 0.51, z: 0 };
image[4] = { x: 0.26, y: 0.38, z: 0 };
image[12] = { x: 0.36, y: 0.28, z: 0 };
image[20] = { x: 0.46, y: 0.34, z: 0 };
const hands = [{ side: "L" as const, score: 1, tips: [], image }];

function setup() {
  const scheduler = depthScheduler();
  const rgba = new Uint8ClampedArray(4 * size);
  rgba.fill(240, 4 * 110 * width);
  const raster = { width, height, rgba };
  function sample(atMs: number, detected: HandFrame["hands"] = []) {
    scheduler.observe(raster);
    return scheduler.next(raster, { atMs, hands: detected }, true);
  }
  sample(0);
  return { scheduler, sample, raster };
}

it("pads all fingers and the wrist and excludes unchanged keys", () => {
  const { sample, raster } = setup();
  const rect = sample(60, hands)?.rect;
  if (!rect) throw Error("Missing hand crop");
  expect(rect).toEqual({ left: 55, top: 29, width: 76, height: 74 });
  const roi = normalizedRoi(rect, raster);
  for (const p of image) {
    expect(p.x).toBeGreaterThan(roi.x + 0.04);
    expect(p.x).toBeLessThan(roi.x + roi.width - 0.04);
    expect(p.y).toBeGreaterThan(roi.y + 0.07);
  }
  expect(roi.y + roi.height).toBeGreaterThan(0.65);
  expect(rect.top + rect.height).toBeLessThan(110);
  expect(rect.width * rect.height).toBeLessThan(size * 0.15);
});

it("includes motion between passes and does not scan static keys", () => {
  const { sample, raster } = setup();
  const at = 4 * (60 * width + 195);
  raster.rgba.fill(150, at, at + 3);
  expect(sample(20)).toBeUndefined();
  const rect = sample(60, hands)?.rect;
  if (!rect) throw Error("Missing combined crop");
  expect(rect.left).toBeLessThan(60);
  expect(rect.left + rect.width).toBeGreaterThan(195);
  expect(rect.top + rect.height).toBeLessThan(110);
  raster.rgba.fill(145, at, at + 3);
  expect(sample(120)).toBeUndefined();
  raster.rgba.fill(0, at, at + 3);
  expect(sample(180)?.rect?.width).toBe(42);
});

it("combines both hands and accepts tips without a wrist", () => {
  const { sample } = setup();
  const tips = [{ x: 0.86, y: 0.44 }];
  const rect = sample(60, [...hands, { side: "R", score: 1, tips }])?.rect;
  if (!rect) throw Error("Missing two hands");
  expect(rect.left).toBeLessThan(60);
  expect(rect.left + rect.width).toBeGreaterThan(0.9 * width);
  expect(rect.top + rect.height).toBeLessThan(110);
});

it("detects new motion on keys and clips to the frame edge", () => {
  const { sample, raster } = setup();
  raster.rgba.fill(10, 4 * (144 * width + 258));
  expect(sample(60)?.rect).toEqual({
    left: width - 42,
    top: height - 42,
    width: 42,
    height: 42,
  });
  raster.rgba.fill(80);
  expect(sample(120)).toBeUndefined();
  expect(sample(240)).toEqual({ rect: undefined });
});

it("waits for stable samples and resets the full frame clock", () => {
  const { scheduler, raster } = setup();
  scheduler.reset();
  function warm(atMs: number) {
    return scheduler.next(raster, { atMs, hands }, false);
  }
  for (let i = 0; i < stableFrames; i++) {
    expect(warm(i * 180)).toEqual({ rect: undefined });
    expect(warm(i * 180 + 60)).toBeUndefined();
  }
  const atMs = (stableFrames - 1) * 180 + 60;
  expect(scheduler.next(raster, { atMs, hands }, true)?.rect).toBeDefined();
  scheduler.reset();
  expect(warm(atMs + 1)).toEqual({ rect: undefined });
});

it("runs three hand passes per full interval and slows down at rest", () => {
  const { scheduler, sample } = setup();
  expect(scheduler.refreshMode()).toBe("auto");
  expect(sample(59, hands)).toBeUndefined();
  for (const t of [60, 120, 180]) expect(sample(t, hands)?.rect).toBeDefined();
  expect(sample(1679)).toBeUndefined();
  expect(sample(1680)).toEqual({ rect: undefined });
  expect(sample(6500, hands)?.rect).toBeDefined();
  expect(sample(6680, hands)).toEqual({ rect: undefined });
  scheduler.setRefreshMode("full");
  expect(sample(6681, hands)).toEqual({ rect: undefined });
  expect(sample(6741, hands)).toBeUndefined();
  expect(sample(6861, hands)).toEqual({ rect: undefined });
});

function scene() {
  const rect = { left: 21, top: 15, width: 64, height: 52 };
  const rgba = new Uint8ClampedArray(4 * size);
  const inverse = Float32Array.from({ length: size }, (_, i) => i / size);
  const base = { width, height, rgba, inverse };
  const index = (i: number) =>
    (rect.top + Math.floor(i / rect.width)) * width +
    rect.left +
    (i % rect.width);
  const values = Float32Array.from(
    { length: rect.width * rect.height },
    (_, i) => 2.5 * Number(inverse[index(i)]) + 7,
  );
  const crop = { ...cropRaster(base, rect), inverse: values };
  const mask = new Uint8Array(size);
  return { base, rect, crop, index, mask };
}

it("removes affine seam error without fitting a hand at the border", () => {
  const { base, rect, crop, index, mask } = scene();
  for (let i = 0; i < rect.width; i++) {
    mask[index(i)] = 1;
    crop.inverse[i] = 12;
  }
  crop.rgba.fill(180);
  const merged = mergeDepth(base, rect, crop, mask);
  expect(merged.inverse[index(0)]).toBeCloseTo(2, 5);
  const errors = merged.inverse.map((v, i) =>
    mask[i] ? 0 : Math.abs(v - Number(base.inverse[i])),
  );
  expect(Math.max(...errors)).toBeLessThan(0.000001);
  expect(merged.rgba[index(0) * 4]).toBe(180);
  expect(merged.rgba[index(0) * 4 - 1]).toBe(0);
  expect(base.rgba[index(0) * 4]).toBe(0);
});

it("uses a median shift on flat borders and skips invalid samples", () => {
  const { base, rect, crop, index, mask } = scene();
  base.inverse.fill(4);
  crop.inverse.fill(8);
  crop.inverse[0] = NaN;
  crop.inverse[1] = 13;
  crop.inverse[195] = 10;
  const merged = mergeDepth(base, rect, crop, mask);
  expect(merged.inverse[index(0)]).toBe(4);
  expect(merged.inverse[index(1)]).toBe(4);
  expect(merged.inverse[index(195)]).toBe(6);
});
