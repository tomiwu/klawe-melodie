import { Matrix4, Vector3 } from "three";
import { expect, it } from "vitest";
import type { Joint } from "../camera/types";
import { halfAngle, nominal, project, type Camera } from "./camera";
import {
  cvToWorld,
  cvToWorldMatrix,
  estimateMetricScale,
  FALLBACK_SCALE,
  inClearanceBox,
  registerRoom,
  registerRoomPoints,
} from "./room-register";

const cameras: Camera[] = [
  nominal(),
  nominal(640, 480, false),
  { ...nominal(), angles: { x: 0.9, y: 0.3, z: -0.2 } },
  {
    ...nominal(800, 600, false),
    center: { x: 120, y: 500, z: -300 },
    angles: { x: 0.5, y: -0.4, z: 0.25 },
    halfFov: 0.7,
  },
];

const samples: Joint[] = [
  { x: 0, y: 0, z: 1 },
  { x: 0.3, y: -0.2, z: 1.5 },
  { x: -0.6, y: 0.4, z: 2.2 },
  { x: 1, y: 1, z: 3 },
];

function focal(camera: Camera) {
  return camera.width / (2 * Math.tan(halfAngle(camera)));
}

function toCv(camera: Camera, world: Joint): Joint {
  const { x, y, depth } = project(camera, world);
  const f = focal(camera);
  return {
    x: ((x - camera.width / 2) * depth) / f,
    y: ((y - camera.height / 2) * depth) / f,
    z: depth,
  };
}

function near(actual: Joint, expected: Joint) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
  expect(actual.z).toBeCloseTo(expected.z, 6);
}

function keybedCloud(camera: Camera, count: number) {
  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    const world = { x: -300 + 60 * i, y: 0, z: -100 + 8 * (i % 5) };
    const cv = toCv(camera, world);
    values.push(cv.x / 1000, cv.y / 1000, cv.z / 1000);
  }
  return new Float32Array(values);
}

it("projects converted points to the pixel of the source ray", () => {
  for (const camera of cameras)
    for (const p of samples) {
      const projected = project(camera, cvToWorld(camera, p, 250));
      expect(projected.depth).toBeCloseTo(p.z * 250, 6);
      expect(projected.x).toBeCloseTo(
        camera.width / 2 + (focal(camera) * p.x) / p.z,
        6,
      );
      expect(projected.y).toBeCloseTo(
        camera.height / 2 + (focal(camera) * p.y) / p.z,
        6,
      );
    }
});

it("restores world points through project and back", () => {
  for (const camera of cameras) {
    const world = { x: 40, y: 80, z: -20 };
    near(cvToWorld(camera, toCv(camera, world), 1), world);
  }
});

it("places the camera origin at the camera centre", () => {
  for (const camera of cameras)
    near(cvToWorld(camera, { x: 0, y: 0, z: 0 }, 500), camera.center);
});

it("mirrors the horizontal axis only when the camera is mirrored", () => {
  const mirrored = cvToWorld(nominal(1280, 720, true), samples[1] as Joint, 1);
  const plain = cvToWorld(nominal(1280, 720, false), samples[1] as Joint, 1);
  expect(mirrored.x).toBeCloseTo(-plain.x, 6);
  expect(mirrored.y).toBeCloseTo(plain.y, 6);
  expect(mirrored.z).toBeCloseTo(plain.z, 6);
});

it("builds a matrix equal to the point transform", () => {
  for (const camera of cameras) {
    const matrix = cvToWorldMatrix(camera, 640);
    expect(matrix).toBeInstanceOf(Matrix4);
    for (const p of samples) {
      const out = new Vector3(p.x, p.y, p.z).applyMatrix4(matrix);
      near(out, cvToWorld(camera, p, 640));
    }
  }
});

it("estimates the scale from points on the keybed", () => {
  for (const camera of cameras.slice(0, 2))
    expect(estimateMetricScale(camera, keybedCloud(camera, 12))).toBeCloseTo(
      1000,
      3,
    );
});

it("follows a cloud that uses another unit", () => {
  const camera = nominal();
  const cloud = keybedCloud(camera, 12).map((v) => v * 100);
  expect(estimateMetricScale(camera, cloud)).toBeCloseTo(10, 3);
});

it("falls back to 1000 with fewer than five anchors", () => {
  const camera = nominal();
  expect(estimateMetricScale(camera, keybedCloud(camera, 4))).toBe(
    FALLBACK_SCALE,
  );
  expect(estimateMetricScale(camera, new Float32Array(0))).toBe(1000);
});

it("ignores points behind the camera or off the keybed", () => {
  const camera = nominal();
  const behind = new Float32Array(30)
    .fill(0)
    .map((_, i) => (i % 3 === 2 ? -1 : 0));
  expect(estimateMetricScale(camera, behind)).toBe(1000);
  const off = Float32Array.from({ length: 30 }, (_, i) =>
    i % 3 === 2 ? 1 : i % 3 === 0 ? 3 : 0,
  );
  expect(estimateMetricScale(camera, off)).toBe(1000);
});

it("tests the clearance box edges", () => {
  expect(inClearanceBox({ x: 0, y: 50, z: -50 })).toBe(true);
  expect(inClearanceBox({ x: 415, y: -15, z: -140 })).toBe(true);
  expect(inClearanceBox({ x: -415, y: 180, z: 60 })).toBe(true);
  expect(inClearanceBox({ x: 416, y: 50, z: -50 })).toBe(false);
  expect(inClearanceBox({ x: 0, y: -16, z: -50 })).toBe(false);
  expect(inClearanceBox({ x: 0, y: 181, z: -50 })).toBe(false);
  expect(inClearanceBox({ x: 0, y: 50, z: -141 })).toBe(false);
  expect(inClearanceBox({ x: 0, y: 50, z: 61 })).toBe(false);
});

function cvFor(camera: Camera, world: Joint, scale: number) {
  const cv = toCv(camera, world);
  return [cv.x / scale, cv.y / scale, cv.z / scale];
}

it("removes the clearance box and keeps room points", () => {
  const camera = nominal();
  const inside = { x: 0, y: 50, z: -50 };
  const wall = { x: 0, y: 300, z: -1500 };
  const floor = { x: 600, y: -400, z: 300 };
  const cv = new Float32Array([
    ...cvFor(camera, inside, 1000),
    ...cvFor(camera, wall, 1000),
    ...cvFor(camera, floor, 1000),
  ]);
  const rgb = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const result = registerRoomPoints(camera, cv, rgb, 1000);
  expect(result.positionsMm).toHaveLength(6);
  expect(result.positionsMm[1]).toBeCloseTo(300, 2);
  expect(Array.from(result.rgb)).toEqual([4, 5, 6, 7, 8, 9]);
});

it("removes points outside the room bounds", () => {
  const camera = nominal();
  const outside: Joint[] = [
    { x: 2600, y: 100, z: 0 },
    { x: -2500, y: 100, z: 0 },
    { x: 500, y: -901, z: 0 },
    { x: 500, y: 1801, z: 0 },
    { x: 500, y: 100, z: -2001 },
    { x: 500, y: 100, z: 1201 },
  ];
  const cv = new Float32Array(outside.flatMap((p) => cvFor(camera, p, 1)));
  const result = registerRoom(camera, cv, new Uint8Array(18), 1);
  expect(result.positionsMm).toHaveLength(0);
  expect(result.indices).toHaveLength(0);
});

it("keeps points just inside the bounds", () => {
  const camera = nominal();
  const edge: Joint[] = [
    { x: 2490, y: -890, z: 1190 },
    { x: 500, y: 1790, z: -1990 },
  ];
  const cv = new Float32Array(edge.flatMap((p) => cvFor(camera, p, 1)));
  expect(registerRoom(camera, cv, new Uint8Array(6), 1).indices).toHaveLength(
    2,
  );
});

it("drops points that are not finite", () => {
  const camera = nominal();
  const cv = new Float32Array([NaN, 0, 1, 0, Infinity, 1]);
  expect(registerRoom(camera, cv, new Uint8Array(6), 1).indices).toHaveLength(
    0,
  );
});

it("estimates the scale when no override is given", () => {
  const camera = nominal();
  const cloud = keybedCloud(camera, 12);
  const result = registerRoom(camera, cloud, new Uint8Array(36));
  expect(result.scaleMmPerUnit).toBeCloseTo(1000, 3);
  expect(result.indices.length).toBeLessThan(12);
});

it("pads missing colours with zero and records source indices", () => {
  const camera = nominal();
  const cv = new Float32Array([
    ...cvFor(camera, { x: 600, y: 300, z: -1000 }, 1),
    ...cvFor(camera, { x: 700, y: 300, z: -1000 }, 1),
  ]);
  const result = registerRoom(camera, cv, new Uint8Array([9, 9, 9]), 1);
  expect(Array.from(result.indices)).toEqual([0, 1]);
  expect(Array.from(result.rgb)).toEqual([9, 9, 9, 0, 0, 0]);
});
