import { expect, it, vi } from "vitest";
import { backProject, halfAngle, nominal, project } from "../world/camera";
import type { Raster } from "../world/point-cloud";
import {
  borderPoints,
  insideFrame,
  meanColor,
  outpaint,
  outpaintBorder,
  reflect,
  resample,
  roomBounds,
  widenedCamera,
} from "./room-outpaint";

const camera = nominal(259, 147);

function gradient(width: number, height: number): Raster {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++)
    rgba.set([i % width, Math.floor(i / width), 100, 255], i * 4);
  return { width, height, rgba };
}

it("reflects indices across both frame edges", () => {
  expect(reflect(-1, 4)).toBe(0);
  expect(reflect(-2, 4)).toBe(1);
  expect(reflect(4, 4)).toBe(3);
  expect(reflect(9, 4)).toBe(1);
  expect(reflect(2, 4)).toBe(2);
});

it("averages the colour of a frame", () => {
  expect(meanColor(gradient(2, 1))).toEqual([0.5, 0, 100]);
  expect(
    meanColor({ width: 0, height: 0, rgba: new Uint8ClampedArray(0) }),
  ).toEqual([0, 0, 0]);
});

it("pads each side by half of the frame and keeps the centre", () => {
  const frame = gradient(8, 4);
  const { raster, scale } = outpaint(frame);
  expect([raster.width, raster.height, scale]).toEqual([16, 8, 2]);
  const at = (x: number, y: number) =>
    Array.from(raster.rgba.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 4));
  expect(at(4, 2)).toEqual([0, 0, 100, 255]);
  expect(at(11, 5)).toEqual([7, 3, 100, 255]);
});

it("continues the edge colour and feathers towards the mean", () => {
  const { raster } = outpaint(gradient(8, 4));
  const red = (x: number, y: number) => raster.rgba[(y * 16 + x) * 4] as number;
  expect(red(3, 2)).toBe(0);
  expect(red(0, 2)).toBeGreaterThan(red(3, 2));
  expect(
    raster.rgba.every((_, i) => i % 4 !== 3 || raster.rgba[i] === 255),
  ).toBe(true);
});

it("resamples to the requested size", () => {
  const small = resample(gradient(8, 4), 4, 2);
  expect(small.width).toBe(4);
  expect(Array.from(small.rgba.subarray(0, 4))).toEqual([1, 1, 100, 255]);
});

it("widens the field of view without moving the optical centre", () => {
  const wide = widenedCamera(camera, 2);
  expect(wide.center).toEqual(camera.center);
  expect(wide.angles).toEqual(camera.angles);
  expect(wide.mirrored).toBe(true);
  expect(wide.width).toBe(518);
  expect(halfAngle(wide)).toBeGreaterThan(halfAngle(camera));
  const p = { x: 40, y: 0, z: -20 };
  const a = project(camera, p);
  const b = project(wide, p);
  expect(b.x - 259).toBeCloseTo(a.x - 129.5, 6);
  expect(b.y - 147).toBeCloseTo(a.y - 73.5, 6);
  const back = backProject(wide, { x: b.x, y: b.y }, 0);
  expect(back.x).toBeCloseTo(40, 6);
  expect(back.z).toBeCloseTo(-20, 6);
});

it("tells inner and border points apart", () => {
  const inner = { x: 0, y: 0, z: -60 };
  const far = { x: 900, y: 0, z: -60 };
  const behind = { x: 0, y: 360, z: -900 };
  expect(insideFrame(camera, inner)).toBe(true);
  expect(insideFrame(camera, far)).toBe(false);
  expect(insideFrame(camera, behind)).toBe(false);
});

it("keeps only border points", () => {
  const cloud = {
    positionsMm: new Float32Array([0, 0, -60, 900, 0, -60, 0, 0, -60]),
    rgb: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    heightAt: () => undefined,
  };
  const border = borderPoints(camera, cloud);
  expect(Array.from(border.positionsMm)).toEqual([900, 0, -60]);
  expect(Array.from(border.rgb)).toEqual([4, 5, 6]);
});

it("limits the room to the enclosure", () => {
  expect(roomBounds({ x: 0, y: 0, z: 0 })).toBe(true);
  expect(roomBounds({ x: 1500, y: 0, z: 0 })).toBe(false);
});

function planeDepth(scale: number) {
  const wide = widenedCamera(camera, scale);
  const inverse = new Float32Array(259 * 147);
  for (let i = 0; i < inverse.length; i++) {
    const uv = {
      x: (((i % 259) + 0.5) * wide.width) / 259,
      y: ((Math.floor(i / 259) + 0.5) * wide.height) / 147,
    };
    inverse[i] = 1320 / project(wide, backProject(wide, uv, 0)).depth - 0.7;
  }
  return inverse;
}

it("unprojects only the border of a widened depth map", async () => {
  const frame = gradient(259, 147);
  const scale = outpaint(frame).scale;
  const infer = vi.fn(() => Promise.resolve(planeDepth(scale)));
  const border = await outpaintBorder(camera, frame, infer);
  expect(infer).toHaveBeenCalledOnce();
  expect(border?.positionsMm.length).toBeGreaterThan(3000);
  const p = border?.positionsMm ?? new Float32Array(0);
  for (let i = 0; i < p.length; i += 3) {
    expect(Math.abs(p[i + 1] as number)).toBeLessThan(1e-3);
    expect(
      insideFrame(camera, {
        x: p[i] as number,
        y: p[i + 1] as number,
        z: p[i + 2] as number,
      }),
    ).toBe(false);
  }
});

it("returns nothing when the depth request fails or has the wrong size", async () => {
  const frame = gradient(259, 147);
  const failing = () => Promise.reject(new Error("offline"));
  expect(await outpaintBorder(camera, frame, failing)).toBeUndefined();
  const short = () => Promise.resolve(new Float32Array(3));
  expect(await outpaintBorder(camera, frame, short)).toBeUndefined();
});

it("returns nothing when the depth map cannot be calibrated", async () => {
  const flat = () => Promise.resolve(new Float32Array(259 * 147).fill(1));
  expect(
    await outpaintBorder(camera, gradient(259, 147), flat),
  ).toBeUndefined();
});
