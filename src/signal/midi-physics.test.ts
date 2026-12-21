import { expect, it } from "vitest";
import {
  FIXED_ATTACK_SECONDS,
  ONSET_MS,
  STRIKE_WEIGHT,
  attackFor,
  attackSeconds,
  heightPull,
  strikeWeight,
} from "./midi-physics";

it("makes the attack faster for harder strikes", () => {
  expect(attackSeconds(1)).toBeCloseTo(0.05075, 5);
  expect(attackSeconds(127)).toBeCloseTo(0.01925, 5);
  expect(attackSeconds(64)).toBeLessThan(attackSeconds(30));
  expect(attackSeconds(100)).toBeLessThan(attackSeconds(64));
});

it("keeps the attack inside the clamp for out of range velocity", () => {
  expect(attackSeconds(-50)).toBe(attackSeconds(1));
  expect(attackSeconds(500)).toBe(attackSeconds(127));
  for (const v of [0, 1, 64, 127, 300])
    expect(attackSeconds(v)).toBeGreaterThanOrEqual(0.012);
});

it("falls back to the fixed attack when physics is off or velocity is unknown", () => {
  expect(attackFor(false, 127)).toBe(FIXED_ATTACK_SECONDS);
  expect(attackFor(true, undefined)).toBe(FIXED_ATTACK_SECONDS);
  expect(attackFor(true, 127)).toBe(attackSeconds(127));
});

it("pulls the height hard at first and releases smoothly", () => {
  expect(heightPull(0)).toBe(0);
  expect(heightPull(0.125)).toBeCloseTo(0.5, 5);
  expect(heightPull(0.25)).toBe(1);
  expect(heightPull(1)).toBe(1);
  expect(heightPull(-1)).toBe(0);
});

it("gives a strike bonus only near the onset and only when on", () => {
  expect(strikeWeight(true, 127, 0)).toBeCloseTo(STRIKE_WEIGHT, 5);
  expect(strikeWeight(true, 64, ONSET_MS)).toBeCloseTo(
    (STRIKE_WEIGHT * 64) / 127,
    5,
  );
  expect(strikeWeight(true, 127, -ONSET_MS)).toBeGreaterThan(0);
  expect(strikeWeight(true, 127, ONSET_MS + 1)).toBe(0);
  expect(strikeWeight(true, 127, -ONSET_MS - 1)).toBe(0);
  expect(strikeWeight(false, 127, 0)).toBe(0);
  expect(strikeWeight(true, undefined, 0)).toBe(0);
  expect(strikeWeight(true, 0, 0)).toBeGreaterThan(0);
});
