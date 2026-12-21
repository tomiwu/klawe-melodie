import { Matrix4, Vector3 } from "three";
import type { Joint } from "../camera/types";
import { backProject, halfAngle, project, type Camera } from "./camera";
import { median } from "./cloud-sample";
import type { PointSamples } from "./point-completion";

export const FALLBACK_SCALE = 1000;
export const MINIMUM_ANCHORS = 5;

export interface RegisteredPoints extends PointSamples {
  indices: Uint32Array;
  scaleMmPerUnit: number;
}

const keybed = { x: 380, near: -10, far: -130 };
const clearance = {
  x: 415,
  yLow: -15,
  yHigh: 180,
  zLow: -140,
  zHigh: 60,
};
const bounds = { x: 2500, yLow: -900, yHigh: 1800, zLow: -2000, zHigh: 1200 };
const origin: Joint = { x: 0, y: 0, z: 0 };

function turn(a: number, b: number, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [a * c - b * s, a * s + b * c];
}

function pointAt(values: ArrayLike<number>, i: number): Joint {
  return {
    x: values[3 * i] as number,
    y: values[3 * i + 1] as number,
    z: values[3 * i + 2] as number,
  };
}

function colorAt(rgb: ArrayLike<number>, i: number) {
  return [0, 1, 2].map((k) => rgb[3 * i + k] ?? 0);
}

export function cvToWorld(
  camera: Camera,
  p: Joint,
  scaleMmPerUnit: number,
): Joint {
  const { center, angles } = camera;
  const side = (camera.mirrored ? p.x : -p.x) * scaleMmPerUnit;
  const [across, up] = turn(side, -p.y * scaleMmPerUnit, angles.z);
  const [height, forward] = turn(up, p.z * scaleMmPerUnit, angles.x);
  const [z, x] = turn(forward, across, angles.y);
  return { x: center.x + x, y: center.y + height, z: center.z + z };
}

export function cvToWorldMatrix(camera: Camera, scaleMmPerUnit: number) {
  const base = cvToWorld(camera, origin, scaleMmPerUnit);
  const axis = (p: Joint) => {
    const w = cvToWorld(camera, p, scaleMmPerUnit);
    return new Vector3(w.x - base.x, w.y - base.y, w.z - base.z);
  };
  return new Matrix4()
    .makeBasis(
      axis({ x: 1, y: 0, z: 0 }),
      axis({ x: 0, y: 1, z: 0 }),
      axis({ x: 0, y: 0, z: 1 }),
    )
    .setPosition(base.x, base.y, base.z);
}

function onKeybed(p: Joint) {
  return Math.abs(p.x) <= keybed.x && p.z >= keybed.far && p.z <= keybed.near;
}

function anchorRatio(camera: Camera, focal: number, p: Joint) {
  if (!(p.z > 0)) return;
  const pixel = {
    x: camera.width / 2 + (focal * p.x) / p.z,
    y: camera.height / 2 + (focal * p.y) / p.z,
  };
  const anchor = backProject(camera, pixel, 0);
  if (!onKeybed(anchor)) return;
  return project(camera, anchor).depth / p.z;
}

export function estimateMetricScale(
  camera: Camera,
  cvPositions: ArrayLike<number>,
) {
  const focal = camera.width / (2 * Math.tan(halfAngle(camera)));
  const ratios: number[] = [];
  for (let i = 0; i < cvPositions.length / 3; i++) {
    const ratio = anchorRatio(camera, focal, pointAt(cvPositions, i));
    if (ratio !== undefined && ratio > 0) ratios.push(ratio);
  }
  return ratios.length < MINIMUM_ANCHORS ? FALLBACK_SCALE : median(ratios);
}

export function inClearanceBox(p: Joint) {
  return (
    Math.abs(p.x) <= clearance.x &&
    p.y >= clearance.yLow &&
    p.y <= clearance.yHigh &&
    p.z >= clearance.zLow &&
    p.z <= clearance.zHigh
  );
}

function inBounds(p: Joint) {
  return (
    Math.abs(p.x) < bounds.x &&
    p.y >= bounds.yLow &&
    p.y <= bounds.yHigh &&
    p.z >= bounds.zLow &&
    p.z <= bounds.zHigh
  );
}

function keep(p: Joint) {
  return inBounds(p) && !inClearanceBox(p);
}

export function registerRoom(
  camera: Camera,
  cvPositions: ArrayLike<number>,
  rgb: ArrayLike<number>,
  scaleOverride?: number,
): RegisteredPoints {
  const scaleMmPerUnit =
    scaleOverride ?? estimateMetricScale(camera, cvPositions);
  const indices: number[] = [];
  const positions: number[] = [];
  const colors: number[] = [];
  for (let i = 0; i < cvPositions.length / 3; i++) {
    const p = cvToWorld(camera, pointAt(cvPositions, i), scaleMmPerUnit);
    if (!keep(p)) continue;
    indices.push(i);
    positions.push(p.x, p.y, p.z);
    colors.push(...colorAt(rgb, i));
  }
  return {
    positionsMm: Float32Array.from(positions),
    rgb: Uint8Array.from(colors),
    indices: Uint32Array.from(indices),
    scaleMmPerUnit,
  };
}

export function registerRoomPoints(
  camera: Camera,
  cvPositions: ArrayLike<number>,
  rgb: ArrayLike<number>,
  scaleOverride?: number,
): PointSamples {
  const { positionsMm, rgb: colors } = registerRoom(
    camera,
    cvPositions,
    rgb,
    scaleOverride,
  );
  return { positionsMm, rgb: colors };
}
