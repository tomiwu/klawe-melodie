import { expect, it } from "vitest";
import { shadowHeight } from "./fingertip-shadow";
import type { Pixels } from "./pixels";

const W = 30;
const H = 30;

function frame(paint: (x: number, y: number) => number): Pixels {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = paint(x, y);
      rgba.set([v, v, v, 255], (y * W + x) * 4);
    }
  return { width: W, height: H, rgba };
}

const white = frame(() => 220);
const tip = { x: 0.5, y: 0.5 };

function shadowAt(radius: number) {
  return frame((x, y) => {
    const d = Math.hypot(x - 15, y - 15);
    return Math.abs(d - radius) < 0.8 ? 120 : 220;
  });
}

it("reads a tight shadow as near contact", () => {
  const height = shadowHeight({
    current: shadowAt(2),
    reference: white,
    tip,
    pxPerMm: 0.5,
  });
  expect(height).toBeCloseTo(4, 0);
});

it("reads a wide shadow band as a larger gap", () => {
  const near = shadowHeight({
    current: shadowAt(2),
    reference: white,
    tip,
    pxPerMm: 0.5,
  });
  const far = shadowHeight({
    current: shadowAt(4),
    reference: white,
    tip,
    pxPerMm: 0.5,
  });
  expect(far).toBeGreaterThan(near ?? Infinity);
});

it("bounds the estimate", () => {
  const height = shadowHeight({
    current: shadowAt(5),
    reference: white,
    tip,
    pxPerMm: 0.05,
  });
  expect(height).toBe(45);
});

it("returns nothing without any shadow", () => {
  expect(
    shadowHeight({ current: white, reference: white, tip, pxPerMm: 0.5 }),
  ).toBeUndefined();
});

it("returns nothing for uniform darkening such as a finger body", () => {
  const dark = frame(() => 120);
  expect(
    shadowHeight({ current: dark, reference: white, tip, pxPerMm: 0.5 }),
  ).toBeUndefined();
});

it("returns nothing for bad scale or size", () => {
  expect(
    shadowHeight({
      current: shadowAt(2),
      reference: white,
      tip,
      pxPerMm: 0,
    }),
  ).toBeUndefined();
  const small: Pixels = { width: 2, height: 2, rgba: new Uint8Array(16) };
  expect(
    shadowHeight({ current: small, reference: white, tip, pxPerMm: 1 }),
  ).toBeUndefined();
});

it("ignores samples outside the frame and dark reference pixels", () => {
  const black = frame(() => 0);
  expect(
    shadowHeight({
      current: shadowAt(2),
      reference: black,
      tip: { x: 0, y: 0 },
      pxPerMm: 0.5,
    }),
  ).toBeUndefined();
  expect(
    shadowHeight({
      current: shadowAt(2),
      reference: white,
      tip: { x: 1, y: 1 },
      pxPerMm: 0.5,
    }),
  ).toBeUndefined();
});
