import { expect, it } from "vitest";
import { depression, keyShading, strips, type KeyBox } from "./key-shading";
import type { Mask, Pixels } from "./pixels";

const W = 40;
const H = 20;

function frame(paint: (x: number, y: number) => number): Pixels {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = paint(x, y);
      rgba.set([v, v, v, 255], (y * W + x) * 4);
    }
  return { width: W, height: H, rgba };
}

const white = frame(() => 200);
const box = (pitch: number, x0: number, x1: number): KeyBox => ({
  pitch,
  black: false,
  x0,
  x1,
  y0: 0,
  y1: 1,
});

it("builds a far strip and two side strips", () => {
  const [top, left, right] = strips(box(60, 0, 1));
  expect(top?.y1).toBeCloseTo(0.25);
  expect(left?.x1).toBeCloseTo(0.15);
  expect(right?.x0).toBeCloseTo(0.85);
});

it("returns zero for an unchanged key", () => {
  expect(depression(white, white, box(60, 0, 0.5))).toBe(0);
});

it("rises with the darkening of the key edges", () => {
  const dim = frame(() => 180);
  const dark = frame(() => 150);
  const a = depression(dim, white, box(60, 0, 0.5)) ?? 0;
  const b = depression(dark, white, box(60, 0, 0.5)) ?? 0;
  expect(a).toBeGreaterThan(0);
  expect(b).toBeGreaterThan(a);
  expect(
    depression(
      frame(() => 0),
      white,
      box(60, 0, 0.5),
    ),
  ).toBe(1);
});

it("never goes below zero when the key gets brighter", () => {
  expect(
    depression(
      frame(() => 250),
      white,
      box(60, 0, 0.5),
    ),
  ).toBe(0);
});

it("skips pixels covered by the hand", () => {
  const dark = frame((x) => (x < 20 ? 100 : 200));
  const all: Mask = {
    width: W,
    height: H,
    data: new Uint8Array(W * H).fill(1),
  };
  expect(depression(dark, white, box(60, 0, 0.5), all)).toBeUndefined();
  const half: Mask = {
    width: W,
    height: H,
    data: Uint8Array.from({ length: W * H }, (_, i) => (i % W < 10 ? 1 : 0)),
  };
  expect(depression(dark, white, box(60, 0, 0.5), half)).toBe(1);
});

it("gives nothing for a mismatched frame or an empty box", () => {
  const small: Pixels = { width: 2, height: 2, rgba: new Uint8Array(16) };
  expect(depression(small, white, box(60, 0, 1))).toBeUndefined();
  expect(depression(white, white, box(60, 2, 3))).toBeUndefined();
});

it("ignores reference pixels that are too dark", () => {
  const black = frame(() => 0);
  expect(depression(white, black, box(60, 0, 0.5))).toBeUndefined();
});

it("maps each pitch to its own likelihood", () => {
  const current = frame((x) => (x < 20 ? 200 : 100));
  const result = keyShading(current, white, [
    box(60, 0, 0.5),
    box(61, 0.5, 1),
    box(62, 2, 3),
  ]);
  expect(result.get(60)).toBe(0);
  expect(result.get(61)).toBe(1);
  expect(result.has(62)).toBe(false);
});
