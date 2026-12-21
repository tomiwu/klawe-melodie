import type { Joint } from "./types";
import { halfAngle, project, type Camera } from "../world/camera";
import { pointCloud, type PointCloud, type Raster } from "../world/point-cloud";
import type { PointSamples } from "../world/point-completion";
import { depthHeight, depthWidth, inferDepth } from "./depth";

export const PAD_RATIO = 0.5;
const feather = 0.55;

export interface Outpainted {
  raster: Raster;
  scale: number;
}

export function reflect(i: number, size: number) {
  const period = 2 * size;
  const m = ((i % period) + period) % period;
  return m < size ? m : period - 1 - m;
}

function overshoot(i: number, pad: number, size: number) {
  return Math.max(pad - i, i - (pad + size - 1), 0);
}

export function meanColor(frame: Raster) {
  const count = frame.width * frame.height;
  return [0, 1, 2].map((c) => {
    let sum = 0;
    for (let i = 0; i < count; i++) sum += frame.rgba[i * 4 + c] as number;
    return sum / Math.max(count, 1);
  });
}

function paint(
  frame: Raster,
  out: Raster,
  mean: number[],
  pad: { x: number; y: number },
  at: { x: number; y: number },
) {
  const source =
    (reflect(at.y - pad.y, frame.height) * frame.width +
      reflect(at.x - pad.x, frame.width)) *
    4;
  const outside = Math.hypot(
    overshoot(at.x, pad.x, frame.width),
    overshoot(at.y, pad.y, frame.height),
  );
  const mix = Math.min(1, outside / Math.max(pad.x, pad.y, 1)) * feather;
  const target = (at.y * out.width + at.x) * 4;
  for (let c = 0; c < 3; c++)
    out.rgba[target + c] =
      (frame.rgba[source + c] as number) * (1 - mix) +
      (mean[c] as number) * mix;
  out.rgba[target + 3] = 255;
}

export function outpaint(frame: Raster, ratio = PAD_RATIO): Outpainted {
  const pad = {
    x: Math.round(frame.width * ratio),
    y: Math.round(frame.height * ratio),
  };
  const width = frame.width + 2 * pad.x;
  const height = frame.height + 2 * pad.y;
  const raster = {
    width,
    height,
    rgba: new Uint8ClampedArray(width * height * 4),
  };
  const mean = meanColor(frame);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) paint(frame, raster, mean, pad, { x, y });
  return { raster, scale: width / frame.width };
}

export function resample(frame: Raster, width: number, height: number): Raster {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const x = Math.floor((((i % width) + 0.5) * frame.width) / width);
    const y = Math.floor(
      ((Math.floor(i / width) + 0.5) * frame.height) / height,
    );
    const source = (y * frame.width + x) * 4;
    rgba.set(frame.rgba.subarray(source, source + 4), i * 4);
  }
  return { width, height, rgba };
}

export function widenedCamera(camera: Camera, scale: number): Camera {
  return {
    ...camera,
    width: camera.width * scale,
    height: camera.height * scale,
    halfFov: Math.atan(scale * Math.tan(halfAngle(camera))),
  };
}

export function insideFrame(camera: Camera, p: Joint) {
  const { x, y, depth } = project(camera, p);
  return depth > 0 && x >= 0 && x < camera.width && y >= 0 && y < camera.height;
}

export function roomBounds(p: Joint) {
  return (
    Math.abs(p.x) < 1400 && p.z > -900 && p.z < 700 && p.y > -800 && p.y < 1200
  );
}

export function borderPoints(camera: Camera, cloud: PointCloud): PointSamples {
  const keep: number[] = [];
  const p = cloud.positionsMm;
  for (let i = 0; i < p.length / 3; i++)
    if (
      !insideFrame(camera, {
        x: p[3 * i] as number,
        y: p[3 * i + 1] as number,
        z: p[3 * i + 2] as number,
      })
    )
      keep.push(i);
  const positionsMm = new Float32Array(keep.length * 3);
  const rgb = new Uint8Array(keep.length * 3);
  keep.forEach((from, to) => {
    positionsMm.set(p.subarray(3 * from, 3 * from + 3), 3 * to);
    rgb.set(cloud.rgb.subarray(3 * from, 3 * from + 3), 3 * to);
  });
  return { positionsMm, rgb };
}

export async function outpaintBorder(
  camera: Camera,
  frame: Raster,
  infer: typeof inferDepth = inferDepth,
): Promise<PointSamples | undefined> {
  const padded = outpaint(frame);
  const small = resample(padded.raster, depthWidth, depthHeight);
  const inverse = await infer(small).catch(() => undefined);
  if (inverse?.length !== depthWidth * depthHeight) return;
  const wide = widenedCamera(camera, padded.scale);
  const cloud = pointCloud(
    wide,
    { ...small, inverse },
    undefined,
    undefined,
    roomBounds,
  );
  return cloud && borderPoints(camera, cloud);
}
