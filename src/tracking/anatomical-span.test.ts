import { expect, it } from "vitest";
import type { Proportions } from "../hands3d/scan";
import {
  compatible,
  crosses,
  defaultProportions,
  feasible,
  fullSpanMm,
  maxSpanMm,
  solve,
  spanMm,
  type Option,
  type Placement,
} from "./anatomical-span";

const child: Proportions = {
  widthMm: 45,
  lengthMm: 60,
  fingersMm: [60, 50, 55, 50, 40],
};
const R = (finger: Placement["finger"], pitch: number): Placement => ({
  side: "R",
  finger,
  pitch,
});
const L = (finger: Placement["finger"], pitch: number): Placement => ({
  side: "L",
  finger,
  pitch,
});

it("measures the horizontal distance between keys", () => {
  expect(spanMm(60, 72)).toBeCloseTo(7 * 22.8, 0);
  expect(spanMm(72, 60)).toBe(spanMm(60, 72));
});

it("scales the maximum span with the hand and with finger distance", () => {
  expect(fullSpanMm(child)).toBeLessThan(fullSpanMm(defaultProportions));
  expect(maxSpanMm(defaultProportions, 1, 5)).toBeGreaterThan(
    maxSpanMm(defaultProportions, 1, 2),
  );
  expect(maxSpanMm(defaultProportions, 5, 1)).toBe(
    maxSpanMm(defaultProportions, 1, 5),
  );
  expect(maxSpanMm(defaultProportions, 2, 3)).toBeGreaterThan(
    spanMm(60, 64) - 1,
  );
});

it("detects a lateral crossing of non-thumb fingers per hand", () => {
  expect(crosses(R(2, 64), R(3, 62))).toBe(true);
  expect(crosses(R(2, 62), R(3, 64))).toBe(false);
  expect(crosses(L(2, 62), L(3, 64))).toBe(true);
  expect(crosses(L(2, 64), L(3, 62))).toBe(false);
  expect(crosses(R(1, 67), R(3, 62))).toBe(false);
  expect(crosses(R(3, 62), R(1, 67))).toBe(false);
});

it("rejects the same finger, the same key and crossings", () => {
  expect(compatible(defaultProportions, R(2, 60), R(2, 62))).toBe(false);
  expect(compatible(defaultProportions, R(2, 60), R(3, 60))).toBe(false);
  expect(compatible(defaultProportions, R(3, 64), R(2, 65))).toBe(false);
  expect(compatible(defaultProportions, R(1, 60), R(5, 67))).toBe(true);
});

it("allows an octave for an adult hand and not for a small hand", () => {
  const octave = [R(1, 60), R(5, 72)] as const;
  expect(compatible(defaultProportions, ...octave)).toBe(true);
  expect(compatible(child, ...octave)).toBe(false);
});

it("prunes a very wide span between neighbouring fingers", () => {
  expect(compatible(defaultProportions, R(2, 60), R(3, 62))).toBe(true);
  expect(compatible(defaultProportions, R(2, 60), R(3, 70))).toBe(false);
});

it("uses the locked profile for the side and the default otherwise", () => {
  const profiles = (side: "L" | "R") => (side === "R" ? child : undefined);
  const octave = [R(1, 60)];
  expect(feasible(profiles, octave, R(5, 72))).toBe(false);
  expect(feasible(profiles, [L(1, 60)], L(5, 72))).toBe(true);
  expect(feasible(profiles, [R(1, 60)], L(5, 72))).toBe(true);
});

const option = (placement: Placement, score: number): Option => ({
  ...placement,
  score,
});

it("keeps a valid chord as the best scoring choice", () => {
  const picks = solve(
    [
      [option(R(1, 60), 0.9), option(R(2, 60), 0.5)],
      [option(R(3, 64), 0.8), option(R(2, 64), 0.7)],
      [option(R(5, 67), 0.8)],
    ],
    [],
    () => undefined,
  );
  expect(picks.map((p) => p?.finger)).toEqual([1, 3, 5]);
});

it("replaces a crossing top candidate by a lower feasible one", () => {
  const picks = solve(
    [[option(R(3, 62), 0.9)], [option(R(2, 64), 0.9), option(R(4, 64), 0.6)]],
    [],
    () => undefined,
  );
  expect(picks.map((p) => p?.finger)).toEqual([3, 4]);
});

it("leaves a note open when no feasible finger exists", () => {
  const picks = solve(
    [[option(R(1, 60), 0.9)], [option(R(5, 76), 0.9)]],
    [],
    () => child,
  );
  expect(picks.map((p) => p?.finger)).toEqual([1, undefined]);
});

it("respects fixed placements and prefers more matched notes", () => {
  const picks = solve(
    [[option(R(5, 72), 0.9), option(R(2, 64), 0.1)]],
    [R(1, 60)],
    () => child,
  );
  expect(picks.map((p) => p?.finger)).toEqual([2]);
  expect(solve([], [], () => undefined)).toEqual([]);
});

it("never uses one finger twice", () => {
  const picks = solve(
    [[option(R(2, 60), 0.9)], [option(R(2, 62), 0.9), option(R(3, 62), 0.1)]],
    [],
    () => undefined,
  );
  expect(picks.map((p) => p?.finger)).toEqual([2, 3]);
});
