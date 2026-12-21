import { expect, it } from "vitest";
import { MAX_POSE_WEIGHT, blendPose } from "./pose-blend";

const line = (scale: number, shift = 0) =>
  Array.from({ length: 21 }, (_, i) => ({
    x: shift + i * 0.001 * scale,
    y: 0,
    z: 0,
  }));

it("returns the world joints without a pose", () => {
  const world = line(1);
  expect(blendPose(world, undefined)).toBe(world);
});

it("returns the world joints when the joint counts differ", () => {
  const world = line(1);
  expect(blendPose(world, { joints: line(1).slice(1), weight: 1 })).toBe(world);
});

it("blends toward the pose with a weight capped at the maximum", () => {
  const blended = blendPose(line(1), { joints: line(2), weight: 5 });
  const tip = blended[20];
  expect(tip?.x).toBeCloseTo(
    0.02 * (1 - MAX_POSE_WEIGHT) + 0.04 * MAX_POSE_WEIGHT,
  );
});

it("ignores the origin of the pose", () => {
  const same = blendPose(line(1), { joints: line(1, 5), weight: 0.3 });
  expect(same[20]?.x).toBeCloseTo(0.02);
});

it("never uses a negative weight", () => {
  const blended = blendPose(line(1), { joints: line(2), weight: -1 });
  expect(blended[20]?.x).toBeCloseTo(0.02);
});

it("rejects a pose that differs too much from the world joints", () => {
  const world = line(1);
  expect(blendPose(world, { joints: line(8), weight: 0.4 })).toBe(world);
});

it("copes with empty joint lists", () => {
  expect(blendPose([], { joints: [], weight: 0.4 })).toEqual([]);
});
