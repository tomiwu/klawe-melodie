import { expect, it } from "vitest";
import { halfAngle, nominal, project } from "../world/camera";
import { encodeBinaryPly } from "../world/room-ply";
import {
  currentShot,
  fallbackRaster,
  FALLBACK_HEIGHT,
  FALLBACK_WIDTH,
  worldOutcome,
} from "./room-outcome";

const camera = nominal(64, 36);
const properties = [
  { name: "x", type: "float" },
  { name: "y", type: "float" },
  { name: "z", type: "float" },
  { name: "red", type: "uchar" },
  { name: "green", type: "uchar" },
  { name: "blue", type: "uchar" },
];
const focal = camera.width / (2 * Math.tan(halfAngle(camera)));
const desk = project(camera, { x: 600, y: -82, z: 300 });
const k = desk.depth / focal / 1000;
const wall = [
  (desk.x - camera.width / 2) * k,
  (desk.y - camera.height / 2) * k,
  desk.depth / 1000,
  200,
  100,
  50,
];

it("builds a small fallback raster", () => {
  const raster = fallbackRaster();
  expect([raster.width, raster.height]).toEqual([
    FALLBACK_WIDTH,
    FALLBACK_HEIGHT,
  ]);
  expect(raster.rgba).toHaveLength(FALLBACK_WIDTH * FALLBACK_HEIGHT * 4);
});

it("falls back to a nominal camera without a shot", () => {
  const shot = currentShot(undefined);
  expect(shot.raster.width).toBe(FALLBACK_WIDTH);
  expect(shot.camera).toEqual(nominal(FALLBACK_WIDTH, FALLBACK_HEIGHT));
});

it("keeps the raster and camera of a real shot", () => {
  const raster = { width: 2, height: 1, rgba: new Uint8ClampedArray(8) };
  expect(currentShot({ raster, camera })).toEqual({ raster, camera });
  expect(currentShot({ raster, camera: undefined }).camera).toEqual(
    nominal(2, 1),
  );
});

it("passes server failures through", () => {
  for (const status of ["offline", "missing-engine", "error"] as const)
    expect(worldOutcome({ status }, camera)).toEqual({ status });
});

it("builds a room from a valid ply", () => {
  const buffer = encodeBinaryPly(properties, [wall, wall]);
  const outcome = worldOutcome(
    { status: "ok", buffer, format: "points-ply" },
    camera,
  );
  expect(outcome.status).toBe("ready");
  expect(outcome.build?.group.name).toBe("room-world");
});

it("reports an error for an unreadable ply", () => {
  const buffer = new ArrayBuffer(4);
  expect(
    worldOutcome({ status: "ok", buffer, format: "splat-ply" }, camera),
  ).toEqual({ status: "error" });
});
