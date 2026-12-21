import type { Joint, TrackedHand } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import { halfAngle, ray, type Camera } from "./camera";
import { toStage } from "./keys";
import { pixel } from "./registration";

interface Vec {
  x: number;
  y: number;
  z: number;
}

function scale(v: Vec, k: number): Vec {
  return { x: v.x * k, y: v.y * k, z: v.z * k };
}

function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot(a: Vec, b: Vec) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function axis(camera: Camera, p: Joint): Vec {
  const uv = pixel(camera, p);
  const f = camera.width / (2 * Math.tan(halfAngle(camera)));
  const x = (uv.x - camera.width / 2) / f;
  const y = (uv.y - camera.height / 2) / f;
  return scale(ray(camera, uv), Math.hypot(1, x, y));
}

function span(
  rays: Vec[],
  offsets: number[],
  a: number,
  b: number,
  length: number,
) {
  const u = rays[a] as Vec;
  const v = rays[b] as Vec;
  const delta = sub(u, v);
  const shift = add(
    scale(u, offsets[a] as number),
    scale(v, -(offsets[b] as number)),
  );
  const aa = dot(delta, delta);
  const ab = dot(delta, shift);
  const disc = ab * ab + aa * (length * length - dot(shift, shift));
  return { depth: (Math.sqrt(disc) - ab) / aa, weight: aa };
}

function fit(rays: Vec[], offsets: number[], profile: Proportions) {
  const width = span(rays, offsets, 5, 17, profile.widthMm);
  const length = span(rays, offsets, 0, 9, profile.lengthMm);
  const sum = width.weight + length.weight;
  const spread = Math.abs(width.depth - length.depth);
  if (!(sum > 0.001 && spread < 180)) return;
  return (width.depth * width.weight + length.depth * length.weight) / sum;
}

function place(camera: Camera, rays: Vec[], offsets: number[], depth: number) {
  const points = rays.map((r, i) =>
    add(scale(r, depth + (offsets[i] as number)), camera.center),
  );
  const height = (points[0] as Vec).y;
  if (height < -60 || height > camera.center.y) return;
  const lift = Math.max(0, -Math.min(...points.map((p) => p.y)));
  return points.map((p) => toStage({ x: p.x, y: p.y + lift, z: p.z }));
}

export function palmPose(
  camera: Camera,
  hand: TrackedHand,
  profile: Proportions,
) {
  const { image, world } = hand;
  if (image?.length !== 21 || world?.length !== 21) return;
  const wrist = world[0] as Joint;
  const offsets = world.map((point) => 1000 * (point.z - wrist.z));
  const rays = image.map((point) => axis(camera, point));
  const depth = fit(rays, offsets, profile);
  if (depth) return place(camera, rays, offsets, depth);
}
