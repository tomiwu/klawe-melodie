import { expect, it } from "vitest";
import { keyboardReference } from "./keyboard-reference";
import type { Pixels } from "./pixels";

const solid = (value: number, width = 4, height = 3): Pixels => ({
  width,
  height,
  rgba: new Uint8ClampedArray(width * height * 4).fill(value),
});

it("is not ready before enough clean frames", () => {
  const reference = keyboardReference({ warmup: 3 });
  reference.observe(solid(200), false);
  reference.observe(solid(200), false);
  expect(reference.ready()).toBe(false);
  expect(reference.frame()).toBeUndefined();
  reference.observe(solid(200), false);
  expect(reference.ready()).toBe(true);
  expect(reference.frame()?.rgba[0]).toBe(200);
});

it("ignores frames that show a hand", () => {
  const reference = keyboardReference({ warmup: 1 });
  reference.observe(solid(100), true);
  expect(reference.ready()).toBe(false);
  reference.observe(solid(100), false);
  reference.observe(solid(10), true);
  expect(reference.frame()?.rgba[0]).toBe(100);
});

it("blends clean frames with the moving average", () => {
  const reference = keyboardReference({ alpha: 0.5, warmup: 1 });
  reference.observe(solid(100), false);
  reference.observe(solid(200), false);
  expect(reference.frame()?.rgba[0]).toBe(150);
});

it("starts again when the frame size changes", () => {
  const reference = keyboardReference({ warmup: 2 });
  reference.observe(solid(100), false);
  reference.observe(solid(100), false);
  reference.observe(solid(50, 2, 2), false);
  expect(reference.ready()).toBe(false);
  expect(reference.frame()).toBeUndefined();
});

it("resets on request and does not alias the input", () => {
  const reference = keyboardReference({ warmup: 1 });
  const input = solid(90);
  reference.observe(input, false);
  (input.rgba as Uint8ClampedArray).fill(0);
  expect(reference.frame()?.rgba[0]).toBe(90);
  reference.reset();
  expect(reference.ready()).toBe(false);
  expect(reference.frame()).toBeUndefined();
});
