import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import type { AnatomicalPose } from "../hands3d/anatomy";
import { ANGLE_COUNT, poseSmoother } from "./pose-smoother";

function pose(x: number, angle: number): AnatomicalPose {
  const angles = new Float64Array(ANGLE_COUNT);
  angles[0] = angle;
  return {
    wrist: new Vector3(x, 1, 2),
    orientation: new Quaternion(),
    angles,
  };
}

const step = 1 / 60;

it("passes the first sample through", () => {
  const smoother = poseSmoother();
  const first = pose(4, 0.5);
  const out = smoother.next(first, 0);
  expect(out.wrist.toArray()).toEqual([4, 1, 2]);
  expect(out.angles[0]).toBe(0.5);
  expect(out.orientation).toBe(first.orientation);
});

it("cuts stationary jitter on angles and wrist", () => {
  const smoother = poseSmoother();
  smoother.next(pose(4, 0.5), step);
  let last = pose(4, 0.5);
  for (let i = 0; i < 30; i++) {
    const noise = i % 2 ? 0.01 : -0.01;
    last = smoother.next(pose(4 + noise, 0.5 + noise), step);
  }
  expect(Math.abs((last.angles[0] as number) - 0.5)).toBeLessThan(0.004);
  expect(Math.abs(last.wrist.x - 4)).toBeLessThan(0.004);
});

it("follows a fast strike within a few frames", () => {
  const smoother = poseSmoother();
  smoother.next(pose(4, 0), step);
  let out = pose(4, 0);
  for (let i = 0; i < 6; i++) out = smoother.next(pose(4, 1), step);
  expect(out.angles[0]).toBeGreaterThan(0.8);
});

it("restarts from the next sample after a reset", () => {
  const smoother = poseSmoother();
  smoother.next(pose(4, 0), step);
  smoother.reset();
  expect(smoother.next(pose(9, 1), step).angles[0]).toBe(1);
});

it("leaves extra angles untouched", () => {
  const smoother = poseSmoother();
  const wide = pose(4, 0);
  wide.angles = new Float64Array(ANGLE_COUNT + 1).fill(2);
  expect(smoother.next(wide, 0).angles[ANGLE_COUNT]).toBe(2);
});
