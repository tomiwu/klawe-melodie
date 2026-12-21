import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import type { Joint } from "../camera/types";
import { defaultProportions } from "../tracking/anatomical-span";
import {
  MAX_CORRECTION_MM,
  MAX_HEIGHT_MM,
  chainHeights,
  elevationMm,
  foreshorten,
} from "./bone-perspective";
import { nominal } from "./camera";
import { lift } from "./lift";

function flat(step: number): Joint[] {
  return Array.from({ length: 21 }, (_, i) => ({
    x: 0,
    y: 0,
    z: ((i - 1) % 4) * step,
  }));
}
const levels = (root: number, tip: number) =>
  Array.from({ length: 21 }, (_, i) => {
    const joint = (i - 1) % 4;
    return root + ((tip - root) * joint) / 3;
  });

it("recovers elevation from a shortened projection", () => {
  expect(elevationMm(100, 60)).toBeCloseTo(80, 5);
  expect(elevationMm(100, 100)).toBe(0);
});

it("clamps the elevation to zero when the 2D length exceeds the bone", () => {
  expect(elevationMm(100, 130)).toBe(0);
});

it("lowers a shortened chain and keeps every joint in range", () => {
  const heights = levels(100, 90);
  const next = chainHeights(flat(20), heights, 1, 100);
  expect(next).toHaveLength(4);
  expect(next[0]).toBe(heights[5]);
  expect(next[3]).toBeCloseTo(90 - MAX_CORRECTION_MM, 5);
  expect(next[1]).toBeCloseTo((heights[6] ?? 0) - MAX_CORRECTION_MM / 3, 5);
  for (const v of next) {
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(MAX_HEIGHT_MM);
  }
});

it("raises a chain that already rises when it is shortened", () => {
  const next = chainHeights(flat(20), levels(10, 20), 1, 100);
  expect(next[3]).toBeCloseTo(20 + MAX_CORRECTION_MM, 5);
});

it("moves only part of the way when the goal is far", () => {
  const next = chainHeights(flat(5), levels(60, 60), 0, 95);
  expect(next[3]).toBeCloseTo(60 - MAX_CORRECTION_MM, 5);
});

it("flattens to the knuckle height when the projection is as long as the bone", () => {
  const next = chainHeights(flat(40), levels(50, 40), 2, 100);
  expect(next[3]).toBeCloseTo(50, 5);
});

it("handles a chain without any projected length", () => {
  const next = chainHeights(flat(0), levels(50, 50), 2, 80);
  expect(next).toHaveLength(4);
  expect(next[0]).toBe(50);
});

it("returns the heights unchanged for an incomplete hand", () => {
  expect(foreshorten([], [1, 2, 3], defaultProportions)).toEqual([1, 2, 3]);
  expect(foreshorten(flat(10), [1, 2, 3], defaultProportions)).toEqual([
    1, 2, 3,
  ]);
});

it("keeps the wrist and corrects each chain", () => {
  const heights = levels(40, 30);
  const next = foreshorten(flat(20), heights, defaultProportions);
  expect(next[0]).toBe(heights[0]);
  expect(next).toHaveLength(21);
  expect(next).not.toEqual(heights);
});

function chainLength(joints: Joint[], finger: number) {
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const p = joints[4 * finger + 1 + i] as Joint;
    const q = joints[4 * finger + 2 + i] as Joint;
    sum += 22.8 * Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  }
  return sum;
}

it("keeps lifted finger chains close to the locked scan only when on", () => {
  const hand = fixtureFrame(0, 3000).hands[1];
  if (!hand) throw new Error("fixture");
  const camera = nominal(1280, 720, true);
  const off = lift(camera, hand);
  const on = lift(camera, hand, defaultProportions);
  const error = (joints: Joint[]) =>
    defaultProportions.fingersMm.reduce(
      (sum, mm, f) => sum + Math.abs(chainLength(joints, f) - mm),
      0,
    );
  expect(on.joints).not.toEqual(off.joints);
  expect(error(on.joints)).toBeLessThan(error(off.joints));
  expect(lift(camera, hand, undefined)).toEqual(off);
});
