import type { Joint, Point } from "../camera/types";
import { backProject, project, ray, type Camera } from "./camera";
import { board, pitchMm } from "./keys";

export interface Raster {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface DepthFrame extends Raster {
  inverse: Float32Array;
}

export interface PointCloud {
  positionsMm: Float32Array;
  rgb: Uint8Array;
  heightAt: (uv: Point) => number | undefined;
}

function index(frame: Raster, uv: Point) {
  const x = Math.floor(uv.x * frame.width);
  const y = Math.floor(uv.y * frame.height);
  if (x < 0 || x >= frame.width || y < 0 || y >= frame.height) return -1;
  return y * frame.width + x;
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? NaN;
}

const anchors = board().flatMap((key) => {
  const { y, z } = key.top[0] as Joint;
  const rows = key.black ? [0.3, 0.7] : [0.09, 0.32, 0.65, 0.91];
  return rows.map((row) => ({ x: key.x, y, z: z - row * key.depth }));
});

function pixel(camera: Camera, frame: Raster, i: number) {
  return {
    x: (((i % frame.width) + 0.5) * camera.width) / frame.width,
    y: ((Math.floor(i / frame.width) + 0.5) * camera.height) / frame.height,
  };
}

function samples(camera: Camera, frame: DepthFrame) {
  return anchors.flatMap((p) => {
    const { x, y, depth } = project(camera, p);
    const at = index(frame, { x: x / camera.width, y: y / camera.height });
    const value = frame.inverse[at];
    if (!(depth > 0) || !Number.isFinite(value)) return [];
    const sample = backProject(camera, pixel(camera, frame, at), p.y);
    return [{ q: 1 / project(camera, sample).depth, value: value as number }];
  });
}

function robustGain(pairs: ReturnType<typeof samples>) {
  const slopes: number[] = [];
  for (const a of pairs) {
    for (const b of pairs) {
      if (b.q - a.q > 0.01 * a.q)
        slopes.push((b.value - a.value) / (b.q - a.q));
    }
  }
  return slopes.length < 10 ? NaN : median(slopes);
}

function calibrate(camera: Camera, frame: DepthFrame) {
  const pairs = samples(camera, frame);
  const gain = robustGain(pairs);
  if (!(gain > 0)) return;
  const bias = median(pairs.map((p) => p.value - gain * p.q));
  const error = median(
    pairs.map((p) => Math.abs(gain / (p.value - bias) - 1 / p.q)),
  );
  if (!(error < pitchMm)) return;
  return (value: number) => gain / (value - bias);
}

function projection(camera: Camera, frame: DepthFrame) {
  const forward = ray(camera, { x: camera.width / 2, y: camera.height / 2 });
  const c = camera.center;
  return (i: number, depth: number): Joint => {
    const d = ray(camera, pixel(camera, frame, i));
    const t = depth / (forward.x * d.x + forward.y * d.y + forward.z * d.z);
    return { x: c.x + t * d.x, y: c.y + t * d.y, z: c.z + t * d.z };
  };
}

function inBounds(p: Joint) {
  return (
    Math.abs(p.x) < 21 * pitchMm &&
    Math.abs(p.z) < 12 * pitchMm &&
    Math.abs(p.y) < 8 * pitchMm
  );
}

export function pointCloud(
  camera: Camera,
  frame: DepthFrame,
): PointCloud | undefined {
  const size = frame.width * frame.height;
  if (frame.inverse.length !== size || frame.rgba.length !== 4 * size) return;
  const depthOf = calibrate(camera, frame);
  if (!depthOf) return;
  const point = projection(camera, frame);
  const positions = new Float32Array(size * 3);
  const colors = new Uint8Array(size * 3);
  const heights = new Float32Array(size).fill(NaN);
  let count = 0;
  frame.inverse.forEach((value, i) => {
    const depth = depthOf(value);
    if (!(depth > 0)) return;
    const p = point(i, depth);
    if (!inBounds(p)) return;
    heights[i] = p.y;
    positions.set([p.x, p.y, p.z], count);
    colors.set(frame.rgba.subarray(i * 4, i * 4 + 3), count);
    count += 3;
  });
  return {
    positionsMm: positions.subarray(0, count),
    rgb: colors.subarray(0, count),
    heightAt(uv) {
      const height = heights[index(frame, uv)];
      return Number.isFinite(height) ? height : undefined;
    },
  };
}

export function surfaceCue(
  base: number,
  height: number | undefined,
  thickness: number,
) {
  if (height === undefined || height < thickness || height > 150) return base;
  const offset = Math.max(
    -pitchMm,
    Math.min(2 * pitchMm, height - thickness - base),
  );
  return base + 0.35 * offset;
}

export function palmColor(frame: Raster, image: readonly Point[]) {
  const wrist = image[0];
  if (!wrist) return;
  const samples = [5, 9, 13, 17].flatMap((i) => {
    const joint = image[i];
    if (!joint) return [];
    const at = index(frame, {
      x: (wrist.x + joint.x) / 2,
      y: (wrist.y + joint.y) / 2,
    });
    return at < 0 ? [] : [at * 4];
  });
  if (samples.length < 3) return;
  const channel = (c: number) =>
    median(samples.map((i) => frame.rgba[i + c] as number));
  return (channel(0) << 16) + (channel(1) << 8) + channel(2);
}
