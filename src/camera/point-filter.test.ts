import { expect, it } from "vitest";
import {
  aboveKeyboard,
  dilate,
  keepMask,
  pointFilter,
  PLANE_MM,
  sobelEdges,
} from "./point-filter";

const size = { width: 8, height: 6 };

function step(): Float32Array {
  const depth = new Float32Array(48);
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 8; x++) depth[y * 8 + x] = x < 4 ? 1 : 5;
  return depth;
}

it("drops points within 5 mm of the keyboard plane", () => {
  expect(aboveKeyboard({ x: 0, y: PLANE_MM + 0.1, z: 0 })).toBe(true);
  expect(aboveKeyboard({ x: 0, y: PLANE_MM, z: 0 })).toBe(false);
  expect(aboveKeyboard({ x: 0, y: -3, z: 0 })).toBe(false);
  expect(aboveKeyboard({ x: 5000, y: 50, z: 0 })).toBe(false);
});

it("marks only the depth discontinuity as an edge", () => {
  const edges = sobelEdges(step(), size);
  const row = Array.from(edges.slice(16, 24));
  expect(row).toEqual([0, 0, 0, 1, 1, 0, 0, 0]);
});

it("finds no edge on a flat or non-finite map", () => {
  expect(sobelEdges(new Float32Array(48).fill(2), size).every((v) => !v)).toBe(
    true,
  );
  const holes = new Float32Array(48).fill(NaN);
  expect(sobelEdges(holes, size).every((v) => !v)).toBe(true);
});

it("dilates a mask and clips at the border", () => {
  const mask = new Uint8Array(48);
  mask[0] = 1;
  const out = dilate(mask, size, 1);
  expect(Array.from(out.slice(0, 3))).toEqual([1, 1, 0]);
  expect(Array.from(out.slice(8, 11))).toEqual([1, 1, 0]);
  expect(out[16]).toBe(0);
  expect(out.reduce((a, b) => a + b, 0)).toBe(4);
});

it("keeps pixels near a hand and drops flying pixels at edges", () => {
  const hands = new Uint8Array(48);
  hands[2 * 8 + 1] = 1;
  const keep = keepMask(step(), size, hands);
  expect(keep[2 * 8 + 1]).toBe(1);
  expect(keep[0]).toBe(1);
  expect(keep[2 * 8 + 3]).toBe(0);
  expect(keep[5 * 8 + 7]).toBe(1);
});

it("keeps nothing when no hand is visible", () => {
  const keep = keepMask(step(), size, new Uint8Array(48));
  expect(keep.every((v) => !v)).toBe(true);
});

it("drops pixels farther than the margin from every hand", () => {
  const wide = { width: 20, height: 1 };
  const hands = new Uint8Array(20);
  hands[0] = 1;
  const keep = keepMask(new Float32Array(20).fill(1), wide, hands);
  expect(keep[6]).toBe(1);
  expect(keep[7]).toBe(0);
});

it("returns no restriction when the filter is off", () => {
  const data = { ...size, rgba: new Uint8ClampedArray(), inverse: step() };
  expect(pointFilter(false, data, new Uint8Array(48))).toEqual({});
  const on = pointFilter(true, data, new Uint8Array(48));
  expect(on.bounds).toBe(aboveKeyboard);
  expect(on.keep?.length).toBe(48);
});
