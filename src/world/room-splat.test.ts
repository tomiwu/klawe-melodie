import { Points, PointsMaterial } from "three";
import { expect, it } from "vitest";
import type { Joint } from "../camera/types";
import { halfAngle, nominal, project } from "./camera";
import { disposeTree } from "./room-mesh";
import type { ParsedPly } from "./room-ply";
import { registerRoom } from "./room-register";
import { buildRoomWorld, tuneSplat } from "./room-splat";

const camera = nominal();
const wall: Joint = { x: 0, y: 0, z: 1 };

function toCv(world: Joint): Joint {
  const { x, y, depth } = project(camera, world);
  const f = camera.width / (2 * Math.tan(halfAngle(camera)));
  const k = depth / f / 1000;
  return {
    x: (x - camera.width / 2) * k,
    y: (y - camera.height / 2) * k,
    z: depth / 1000,
  };
}

const hand = [
  { x: 0, y: 50, z: -50 },
  { x: 100, y: 60, z: -60 },
].map(toCv);

function parsed(
  kind: ParsedPly["kind"],
  points: Joint[],
  extra: Partial<ParsedPly> = {},
): ParsedPly {
  return {
    kind,
    count: points.length,
    positions: Float32Array.from(points.flatMap((p) => [p.x, p.y, p.z])),
    rgb: Uint8Array.from(points.flatMap(() => [200, 100, 50])),
    opacity: undefined,
    scale: undefined,
    ...extra,
  };
}

function pointsOf(build: ReturnType<typeof buildRoomWorld>) {
  return build?.group.children[0] as Points;
}

it("builds a named group with one points object", () => {
  const build = buildRoomWorld(parsed("points", [wall, wall]), camera, 1000);
  expect(build?.group.name).toBe("room-world");
  expect(build?.group.children).toHaveLength(1);
  expect(build?.border).toBeUndefined();
  const points = pointsOf(build);
  expect(points).toBeInstanceOf(Points);
  expect(points.geometry.getAttribute("position").count).toBe(2);
  expect(points.geometry.getAttribute("color").count).toBe(2);
  const material = points.material as PointsMaterial;
  expect(material.vertexColors).toBe(true);
  expect(material.map).not.toBeNull();
  expect(material.opacity).toBe(0.9);
});

it("converts colours to linear values", () => {
  const build = buildRoomWorld(parsed("points", [wall]), camera, 1000);
  const color = pointsOf(build).geometry.getAttribute("color");
  expect(color.getX(0)).toBeCloseTo(0.5776, 3);
  expect(color.getY(0)).toBeCloseTo(0.1274, 3);
  expect(color.getZ(0)).toBeCloseTo(0.0319, 3);
});

it("removes points inside the keybed and hand clearance box", () => {
  const cloud = parsed("points", [wall, ...hand, wall]);
  const build = buildRoomWorld(cloud, camera, 1000);
  const positions = pointsOf(build).geometry.getAttribute("position");
  const clear = registerRoom(camera, cloud.positions, cloud.rgb, 1000);
  expect(clear.indices.length).toBeLessThan(cloud.count);
  expect(positions.count).toBe(clear.indices.length);
});

it("returns nothing for empty or invalid input", () => {
  expect(buildRoomWorld(undefined, camera)).toBeUndefined();
  expect(buildRoomWorld(parsed("points", []), camera)).toBeUndefined();
  const cloud = parsed("points", [{ x: NaN, y: 0, z: 1 }]);
  expect(buildRoomWorld(cloud, camera, 1000)).toBeUndefined();
  expect(buildRoomWorld(parsed("points", hand), camera, 1000)).toBeUndefined();
});

it("drops faint splats before registration", () => {
  const cloud = parsed("splat", [wall, wall, wall], {
    opacity: Float32Array.from([0.9, 0.01, 0.5]),
    scale: Float32Array.from([0.01, 0.01, 0.01]),
  });
  const build = buildRoomWorld(cloud, camera, 1000);
  expect(pointsOf(build).geometry.getAttribute("position").count).toBe(2);
});

it("returns nothing when every splat is faint", () => {
  const cloud = parsed("splat", [wall], {
    opacity: Float32Array.from([0.001]),
  });
  expect(buildRoomWorld(cloud, camera, 1000)).toBeUndefined();
});

it("tunes size and opacity from splat statistics", () => {
  const cloud = parsed("splat", [wall, wall, wall], {
    opacity: Float32Array.from([0.8, 0.8, 0.8]),
    scale: Float32Array.from([0.005, 0.005, 0.005]),
  });
  const build = buildRoomWorld(cloud, camera, 1000);
  const material = pointsOf(build).material as PointsMaterial;
  expect(material.opacity).toBeCloseTo(0.8, 6);
  expect(material.size).toBeCloseTo(10 / 22.8, 6);
});

it("clamps the splat size and opacity", () => {
  const registered = registerRoom(
    camera,
    Float32Array.of(0, 0, 1),
    [1, 1, 1],
    1000,
  );
  const big = parsed("splat", [wall], {
    opacity: Float32Array.of(0.1),
    scale: Float32Array.of(1),
  });
  expect(tuneSplat(big, registered)).toEqual({ sizeMm: 48, opacity: 0.6 });
  const small = parsed("splat", [wall], {
    opacity: Float32Array.of(1),
    scale: Float32Array.of(0.0001),
  });
  expect(tuneSplat(small, registered)).toEqual({ sizeMm: 4, opacity: 1 });
});

it("uses default tuning for splats without statistics", () => {
  const registered = registerRoom(
    camera,
    Float32Array.of(0, 0, 1),
    [1, 1, 1],
    1000,
  );
  expect(tuneSplat(parsed("splat", [wall]), registered)).toEqual({
    sizeMm: 14,
    opacity: 0.9,
  });
});

it("estimates the metric scale when no override is given", () => {
  const build = buildRoomWorld(parsed("points", [wall]), camera);
  expect(pointsOf(build).geometry.getAttribute("position").count).toBe(1);
});

it("is disposed by disposeTree", () => {
  const build = buildRoomWorld(parsed("points", [wall]), camera, 1000);
  const points = pointsOf(build);
  let geometryDisposed = 0;
  let materialDisposed = 0;
  points.geometry.addEventListener("dispose", () => geometryDisposed++);
  (points.material as PointsMaterial).addEventListener(
    "dispose",
    () => materialDisposed++,
  );
  if (build) disposeTree(build.group);
  expect(geometryDisposed).toBe(1);
  expect(materialDisposed).toBe(1);
});
