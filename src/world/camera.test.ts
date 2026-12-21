import { expect, it } from "vitest";
import { backProject, halfAngle, nominal, project, ray } from "./camera";

it("places the optical axis at the image centre with square pixels", () => {
  const camera = nominal();
  const axis = ray(camera, { x: 640, y: 360 });
  expect(axis.x).toBe(0);
  expect(axis.y).toBeCloseTo(-Math.sin((40 * Math.PI) / 180), 10);
  expect(axis.z).toBeCloseTo(Math.cos((40 * Math.PI) / 180), 10);
  const level = { ...camera, angles: { x: 0, y: 0, z: 0 } };
  const offset = 490 * Math.tan((35.2 * Math.PI) / 180);
  const p = project(level, { x: offset, y: 360 - offset, z: 0 });
  expect(p.x).toBeCloseTo(1280);
  expect(p.y).toBeCloseTo(1000);
  expect(p.depth).toBe(490);
});

it("mirrors the sensor so high notes move right", () => {
  const world = { x: 140, y: 0, z: -20 };
  const p = project(nominal(), world);
  expect(p.x).toBeGreaterThan(640);
  expect(project(nominal(1280, 720, false), world).x).toBeCloseTo(1280 - p.x);
});

it("round trips raised points through unit rays for both image conventions", () => {
  for (const mirrored of [true, false]) {
    const camera = {
      ...nominal(960, 640, mirrored),
      angles: { x: 0.74, y: 0.08, z: -0.05 },
    };
    const world = { x: -165, y: 11, z: -102 };
    const pixel = project(camera, world);
    const { x, y, z } = ray(camera, pixel);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    const point = backProject(camera, pixel, world.y);
    expect(point.x).toBeCloseTo(world.x, 8);
    expect(point.z).toBeCloseTo(world.z, 8);
    expect(point.y).toBe(world.y);
  }
});

it("rejects parallel and backward intersections", () => {
  const p = { x: 640, y: 360 };
  expect(backProject(nominal(), p, 400).x).toBeNaN();
  expect(
    backProject({ ...nominal(), angles: { x: 0, y: 0, z: 0 } }, p, 0).z,
  ).toBeNaN();
});

it("keeps the focal length when the sensor widens with a wider field of view", () => {
  const camera = nominal();
  const wide = {
    ...camera,
    width: 2560,
    height: 1440,
    halfFov: Math.atan(2 * Math.tan(halfAngle(camera))),
  };
  const p = { x: 90, y: 20, z: -40 };
  const a = project(camera, p);
  const b = project(wide, p);
  expect(b.x - 1280).toBeCloseTo(a.x - 640, 8);
  expect(b.y - 720).toBeCloseTo(a.y - 360, 8);
  expect(halfAngle(camera)).toBeCloseTo((35.2 * Math.PI) / 180, 12);
});
