import { expect, it } from "vitest";
import { nominal, ray } from "../world/camera";
import type { PixelCloud, PointCloud } from "../world/point-cloud";
import {
  fillDepthGrid,
  focalLength,
  gridGeometry,
  gridSize,
  isPixelCloud,
  turnMatrix,
} from "./rgb-mesh-grid";

function pixelCloud(): PixelCloud {
  const camera = nominal();
  const axis = ray(camera, { x: camera.width / 2, y: camera.height / 2 });
  const at = (t: number) => [
    camera.center.x + axis.x * t,
    camera.center.y + axis.y * t,
    camera.center.z + axis.z * t,
  ];
  return {
    width: 2,
    height: 2,
    offsets: Int32Array.from([0, -1, 3, 6]),
    positionsMm: Float32Array.from([...at(400), ...at(500), ...at(600)]),
    rgb: new Uint8Array(9),
    heightAt: () => undefined,
  };
}

it("counts grid vertices along one axis", () => {
  expect(gridSize(10, 2)).toBe(5);
  expect(gridSize(9, 2)).toBe(5);
  expect(gridSize(1, 2)).toBe(1);
});

it("builds an indexed grid with two triangles for each cell", () => {
  const geometry = gridGeometry(5, 3, 2);
  const position = geometry.getAttribute("position");
  expect(position.count).toBe(6);
  expect(position.getX(1)).toBe(2);
  expect(position.getX(2)).toBe(4);
  expect(position.getY(3)).toBe(2);
  expect(geometry.index?.count).toBe(2 * 1 * 6);
  expect(Array.from(geometry.index?.array.slice(0, 6) ?? [])).toEqual([
    0, 3, 1, 1, 3, 4,
  ]);
});

it("clamps the last vertex to the final pixel row and column", () => {
  const geometry = gridGeometry(4, 4, 3);
  const position = geometry.getAttribute("position");
  expect(position.count).toBe(4);
  expect(position.getX(1)).toBe(3);
  expect(position.getY(2)).toBe(3);
});

it("has no triangles for a single column", () => {
  const geometry = gridGeometry(1, 4, 2);
  expect(geometry.index?.count).toBe(0);
});

it("recognizes pixel clouds only", () => {
  const cloud = pixelCloud();
  const base = {
    positionsMm: cloud.positionsMm,
    rgb: cloud.rgb,
    heightAt: cloud.heightAt,
  };
  const { offsets, width, height } = cloud;
  const mixed = (extra: object): PointCloud => Object.assign({}, base, extra);
  expect(isPixelCloud(cloud)).toBe(true);
  expect(isPixelCloud(undefined)).toBe(false);
  expect(isPixelCloud(base)).toBe(false);
  expect(isPixelCloud(mixed({ width, height }))).toBe(false);
  expect(isPixelCloud(mixed({ offsets, height }))).toBe(false);
  expect(isPixelCloud(mixed({ offsets, width }))).toBe(false);
});

it("stores the depth along the camera axis and the keep flag", () => {
  const data = fillDepthGrid(
    new Float32Array(16).fill(9),
    nominal(),
    pixelCloud(),
  );
  expect(data[0]).toBeCloseTo(400, 3);
  expect(data[1]).toBe(1);
  expect(Array.from(data.slice(4, 8))).toEqual([0, 0, 0, 0]);
  expect(data[8]).toBeCloseTo(500, 3);
  expect(data[12]).toBeCloseTo(600, 3);
});

it("applies an external keep mask", () => {
  const keep = Uint8Array.from([1, 1, 0, 1]);
  const data = fillDepthGrid(
    new Float32Array(16),
    nominal(),
    pixelCloud(),
    keep,
  );
  expect(data[1]).toBe(1);
  expect(data[9]).toBe(0);
  expect(data[13]).toBe(1);
});

it("turns the camera basis like the ray function", () => {
  const camera = {
    ...nominal(640, 360, false),
    angles: { x: 0.7, y: -0.4, z: 0.2 },
  };
  const turn = turnMatrix(camera);
  const pixel = { x: 100, y: 50 };
  const local = [-(pixel.x - 320), 180 - pixel.y, focalLength(camera)];
  const e = turn.elements;
  const mapped = [0, 1, 2].map(
    (row) =>
      (e[row] as number) * (local[0] as number) +
      (e[row + 3] as number) * (local[1] as number) +
      (e[row + 6] as number) * (local[2] as number),
  );
  const length = Math.hypot(...mapped);
  const expected = ray(camera, pixel);
  expect((mapped[0] as number) / length).toBeCloseTo(expected.x, 6);
  expect((mapped[1] as number) / length).toBeCloseTo(expected.y, 6);
  expect((mapped[2] as number) / length).toBeCloseTo(expected.z, 6);
});
