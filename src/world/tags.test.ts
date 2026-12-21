import { expect, it } from "vitest";
import type { Tag } from "../camera/aruco";
import type { Joint } from "../camera/types";
import { nominal, project, type Camera } from "./camera";
import { keyAt } from "./keys";
import { registration } from "./registration";
import { smoothPose } from "./solver";
import { tagCorners, type Offset } from "./tags";

const start = nominal();
const target = {
  ...start,
  center: { x: 19, y: 344, z: -465 },
  angles: { x: 0.76, y: -0.045, z: 0.028 },
};
const offset = { dx: 7, dy: -4, dz: 6, yaw: 1.7 };

function image(camera: Camera, p: Joint, reflected = false) {
  const q = project(camera, p);
  const x = q.x / camera.width;
  return { x: reflected ? 1 - x : x, y: q.y / camera.height };
}

function tags(camera: Camera, shift?: Offset, reflected = false): Tag[] {
  return ([0, 1] as const).map((id) => ({
    id,
    corners: tagCorners(id, 32, shift).map((p) => image(camera, p, reflected)),
  }));
}

function check(camera: Camera, expected: Camera) {
  for (const axis of ["x", "y", "z"] as const) {
    expect(camera.center[axis]).toBeCloseTo(expected.center[axis], 3);
    expect(camera.angles[axis]).toBeCloseTo(expected.angles[axis], 5);
  }
}

it("orders the corners from the back left in keyboard coordinates", () => {
  const x = keyAt(48).x;
  expect(tagCorners(0, 32)).toEqual([
    { x: x - 16, y: 12, z: -172.8 },
    { x: x + 16, y: 12, z: -172.8 },
    { x: x + 16, y: 12, z: -140.8 },
    { x: x - 16, y: 12, z: -140.8 },
  ]);
});

it("recovers the pose without taps from either tag or both tags", () => {
  for (const mirrored of [true, false]) {
    const goal = { ...target, mirrored };
    const both = tags(goal, undefined, true);
    for (const subset of [both, both.slice(0, 1), both.slice(1)]) {
      const pose = registration({ ...start, mirrored });
      pose.observe(subset, 32, true);
      expect(pose.locked()).toBe(true);
      expect(pose.source()).toBe("aruco");
      expect(pose.error()?.px).toBeLessThan(0.001);
      check(pose.camera(), goal);
    }
  }
});

it("rejects invalid or contradictory corners", () => {
  const pose = registration(start);
  pose.observe(tags(target), 0, false);
  pose.observe([{ id: 0, corners: [] }], 32, false);
  pose.observe(
    tags(target).map((tag) => ({ ...tag, corners: tag.corners.reverse() })),
    32,
    false,
  );
  pose.observe(
    tags(target).map((tag) => ({
      ...tag,
      corners: tag.corners.map(() => ({ x: NaN, y: 1 })),
    })),
    32,
    false,
  );
  expect(pose.locked()).toBe(false);
});

function displaced(mm: number, degrees: number) {
  return {
    ...start,
    center: { ...start.center, x: mm },
    angles: { ...start.angles, y: (degrees * Math.PI) / 180 },
  };
}

it("ignores small joint motion and clamps large motion", () => {
  expect(smoothPose(start, displaced(0.9, 0.19))).toBe(start);
  expect(smoothPose(start, displaced(2, 0)).center.x).toBeCloseTo(0.7);
  expect(smoothPose(start, displaced(0, 0.5)).angles.y).toBeCloseTo(
    (0.35 * Math.PI) / 360,
    6,
  );
  expect(smoothPose(start, displaced(30, 0)).center.x).toBeCloseTo(3);
  expect(smoothPose(start, displaced(0, 10)).angles.y).toBeCloseTo(
    Math.PI / 180,
    6,
  );
});

it("filters repeated measurements and needs five views of a large change", () => {
  const pose = registration(start);
  for (const mm of [0, 0.5, 2, 2])
    pose.observe(tags(displaced(mm, 0)), 32, false);
  expect(pose.camera().center.x).toBeCloseTo(0.875);
  for (let i = 0; i < 4; i++) {
    pose.observe(tags(target), 32, false);
    expect(pose.camera().center.x).toBeCloseTo(0.875);
  }
  pose.observe(tags(target), 32, false);
  check(pose.camera(), target);
});

it("locks the offset from matched taps and accepts a saved offset", () => {
  const pose = registration(start);
  pose.observe(tags(target, offset), 32, false);
  for (const midi of [60, 84, 72]) {
    pose.refine(midi, image(target, { x: keyAt(midi).x, y: -6, z: -54 }));
  }
  expect(pose.offset()?.yaw).toBeCloseTo(offset.yaw);
  check(pose.camera(), target);
  const restored = registration(start, pose.offset());
  restored.observe(tags(target, offset), 32, false);
  check(restored.camera(), target);
  restored.resetOffset();
  expect(restored.offset()).toBeUndefined();
  expect(registration(start, { ...offset, yaw: 20 }).offset()).toBeUndefined();
});
