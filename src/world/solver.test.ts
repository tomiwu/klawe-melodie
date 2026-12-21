import { expect, it } from "vitest";
import type { Joint } from "../camera/types";
import { nominal, project, type Camera } from "./camera";
import { fitPose, refinePose } from "./solver";

const start = nominal();
const target = {
  ...start,
  center: { x: 19, y: 344, z: -465 },
  angles: { x: 0.76, y: -0.045, z: 0.028 },
};

function observations(camera: Camera, xs = [-225, -145, -75, 80, 145, 220]) {
  return [-15, -119].flatMap((z) =>
    xs.map((x) => {
      const world = { x, y: 0, z };
      return { world, pixel: project(camera, world) };
    }),
  );
}

function distance(a: Joint, b: Joint) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

it("recovers all six pose variables despite a false match", () => {
  const pairs = observations(target);
  pairs.push({
    world: { x: 40, y: 0, z: -30 },
    pixel: { x: 90, y: 85, depth: 1 },
  });
  const pose = fitPose(start, pairs);
  expect(distance(pose.center, target.center)).toBeLessThan(0.01);
  expect(distance(pose.angles, target.angles)).toBeLessThan(0.0001);
  for (const { world, pixel } of observations(target, [-255, 250])) {
    const p = project(pose, world);
    expect(Math.hypot(p.x - pixel.x, p.y - pixel.y)).toBeLessThan(0.1);
  }
});

it("limits each correction and moves toward the measured pose", () => {
  for (const goal of [target, { ...target, center: start.center }]) {
    const next = refinePose(start, observations(goal));
    expect(distance(next.center, start.center)).toBeLessThanOrEqual(1 + 1e-10);
    expect(distance(next.angles, start.angles)).toBeLessThanOrEqual(
      Math.PI / 1800,
    );
    expect(distance(next.angles, goal.angles)).toBeLessThan(
      distance(start.angles, goal.angles),
    );
  }
  expect(refinePose(start, observations(start))).toBe(start);
});

it("freezes on a single row, narrow cluster, diagonal or missing points", () => {
  const pairs = observations(target);
  const diagonal = pairs.map(({ world }) => {
    const point = { ...world, z: world.x / 4 - 70 };
    return { world: point, pixel: project(target, point) };
  });
  for (const weak of [
    [],
    pairs.slice(0, 6),
    observations(target, [0, 20]),
    diagonal,
  ]) {
    expect(fitPose(start, weak)).toBe(start);
    expect(refinePose(start, weak)).toBe(start);
  }
});

it("rejects inconsistent image geometry", () => {
  const pairs = observations(target).map(({ world }) => ({
    world,
    pixel: { x: 640, y: 360 },
  }));
  expect(fitPose(start, pairs)).toBe(start);
  expect(refinePose(start, pairs)).toBe(start);
});

it("rejects nonfinite pixels, points behind the lens and invalid camera positions", () => {
  const pairs = observations(target);
  const invalid = { world: { x: 0, y: 0, z: -1000 }, pixel: { x: 80, y: 40 } };
  expect(fitPose(start, [...pairs, invalid])).toBe(start);
  expect(
    refinePose(start, [
      ...pairs,
      { world: { x: 0, y: 0, z: 0 }, pixel: { x: NaN, y: 0 } },
    ]),
  ).toBe(start);
  for (const center of [
    { x: 0, y: -50, z: -350 },
    { x: 0, y: 40, z: 350 },
    { x: 0, y: 340, z: 3000 },
  ]) {
    const camera = { ...start, center };
    expect(fitPose(camera, pairs)).toBe(camera);
  }
});
