import type { Joint, Point } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import { focal, orient, project, ray, type Camera } from "./camera";

export const PARENT = [
  -1, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19,
] as const;
export const TIPS = [4, 8, 12, 16, 20] as const;
const PALM_RATIO: Record<number, number> = {
  1: 0.55,
  5: 0.95,
  9: 1,
  13: 0.95,
  17: 0.9,
};
const PALM_SIDE: Record<number, number> = {
  5: -0.5,
  9: 0,
  13: 0.27,
  17: 0.5,
};
const PALM_FORWARD: Record<number, number> = {
  5: 0.93,
  9: 1,
  13: 0.95,
  17: 0.93,
};
const SEGMENT = [0.45, 0.29, 0.26] as const;
const SPANS = [
  [5, 17],
  [5, 9],
  [9, 13],
  [13, 17],
  [0, 5],
  [0, 17],
] as const;
const CENTER = [0, 5, 9, 13, 17] as const;
const BIAS_LIMIT_MM = 40;
const CUE_LIMIT_MM = 40;
const MIN_SLOPE = 0.1;
const REFINE_STEPS = 6;

const add = (a: Joint, b: Joint, scale = 1): Joint => ({
  x: a.x + b.x * scale,
  y: a.y + b.y * scale,
  z: a.z + b.z * scale,
});
const dot = (a: Joint, b: Joint) => a.x * b.x + a.y * b.y + a.z * b.z;
const clamp = (low: number, high: number, v: number) =>
  Math.max(low, Math.min(high, v));

function unit(v: Joint): Joint {
  const length = Math.hypot(v.x, v.y, v.z);
  return length > 1e-9 ? add({ x: 0, y: 0, z: 0 }, v, 1 / length) : v;
}

function boneMm(index: number, bone: Proportions) {
  if (PARENT[index] === 0) return bone.lengthMm * (PALM_RATIO[index] ?? 1);
  const finger = Math.floor((index - 1) / 4);
  const segment = SEGMENT[((index - 1) % 4) - 1] ?? 0;
  return (bone.fingersMm[finger] ?? 0) * segment;
}

export function boneLengths(bone: Proportions) {
  return PARENT.map((parent, i) => (parent < 0 ? 0 : boneMm(i, bone)));
}

export function measuredLengths(world: readonly Joint[]) {
  return PARENT.map((parent, i) => {
    const from = world[parent];
    const to = world[i] as Joint;
    return from
      ? 1000 * Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)
      : 0;
  });
}

export function palmCoordinates(index: number, bone: Proportions) {
  return {
    across: (PALM_SIDE[index] ?? 0) * bone.widthMm,
    forward: (PALM_FORWARD[index] ?? 0) * bone.lengthMm,
  };
}

const sub = (a: Joint, b: Joint) => add(a, b, -1);
const ORIGIN: Joint = { x: 0, y: 0, z: 0 };
const AXES: readonly Joint[] = [
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 1, z: 0 },
];

function palmBasis(camera: Camera, world: readonly Joint[]) {
  const forward = unit(
    orient(camera, sub(world[9] as Joint, world[0] as Joint)),
  );
  const span = sub(world[17] as Joint, world[5] as Joint);
  const sides = [span, ...AXES].map((c) =>
    add(orient(camera, c), forward, -dot(orient(camera, c), forward)),
  );
  const side = sides.find((v) => Math.hypot(v.x, v.y, v.z) > 1e-6);
  return { forward, across: side ? unit(side) : forward };
}

type Palm = { bone: Proportions; basis: ReturnType<typeof palmBasis> };

function knuckle(
  basis: ReturnType<typeof palmBasis>,
  index: number,
  bone: Proportions,
) {
  const at = palmCoordinates(index, bone);
  const along = add(ORIGIN, basis.forward, at.forward);
  return add(along, basis.across, at.across);
}

function chained(
  camera: Camera,
  world: readonly Joint[],
  points: readonly Joint[],
  index: number,
  length: number | undefined,
) {
  const from = world[PARENT[index] as number] as Joint;
  const step = unit(orient(camera, sub(world[index] as Joint, from)));
  return add(points[PARENT[index] as number] as Joint, step, length);
}

function joint(
  camera: Camera,
  world: readonly Joint[],
  points: readonly Joint[],
  index: number,
  fit: { lengths: readonly number[]; palm?: Palm },
) {
  return fit.palm && index in PALM_SIDE
    ? knuckle(fit.palm.basis, index, fit.palm.bone)
    : chained(camera, world, points, index, fit.lengths[index]);
}

export function skeleton(
  camera: Camera,
  world: readonly Joint[],
  lengths: readonly number[],
  bone?: Proportions,
) {
  const palm = bone ? { bone, basis: palmBasis(camera, world) } : undefined;
  const points: Joint[] = [ORIGIN];
  for (let i = 1; i < PARENT.length; i++) {
    points.push(joint(camera, world, points, i, { lengths, palm }));
  }
  return points;
}

function centroid(points: readonly Joint[]) {
  const sum = points.reduce((a, p) => add(a, p), { x: 0, y: 0, z: 0 });
  return add({ x: 0, y: 0, z: 0 }, sum, 1 / points.length);
}

function lateral(a: Joint, b: Joint, direction: Joint) {
  const delta = add(b, a, -1);
  const side = add(delta, direction, -dot(delta, direction));
  return Math.hypot(side.x, side.y, side.z);
}

function spanSums(
  points: readonly Joint[],
  pixels: readonly Point[],
  direction: Joint,
) {
  let mm = 0;
  let px = 0;
  for (const [a, b] of SPANS) {
    const p = pixels[a] as Point;
    const q = pixels[b] as Point;
    mm += lateral(points[a] as Joint, points[b] as Joint, direction);
    px += Math.hypot(p.x - q.x, p.y - q.y);
  }
  return { mm, px };
}

export function palmDistance(
  camera: Camera,
  points: readonly Joint[],
  pixels: readonly Point[],
  direction: Joint,
) {
  const { mm, px } = spanSums(points, pixels, direction);
  const axis = ray(camera, { x: camera.width / 2, y: camera.height / 2 });
  const slope = dot(direction, axis);
  return px > 1 && slope > 0.2 ? (focal(camera) * mm) / px / slope : NaN;
}

function projectedSpans(
  camera: Camera,
  local: readonly Joint[],
  origin: Joint,
) {
  const at = local.map((p) => project(camera, add(origin, p)));
  return SPANS.reduce(
    (sum, [a, b]) =>
      sum +
      Math.hypot(
        (at[a]?.x ?? 0) - (at[b]?.x ?? 0),
        (at[a]?.y ?? 0) - (at[b]?.y ?? 0),
      ),
    0,
  );
}

function projectedCenter(
  camera: Camera,
  local: readonly Joint[],
  origin: Joint,
): Point {
  const at = CENTER.map((i) => project(camera, add(origin, local[i] as Joint)));
  const mean = (read: (p: Point) => number) =>
    at.reduce((sum, p) => sum + read(p), 0) / at.length;
  return { x: mean((p) => p.x), y: mean((p) => p.y) };
}

export function refinePlacement(
  camera: Camera,
  local: readonly Joint[],
  pixels: readonly Point[],
  start: number,
) {
  const goal = palmCenter(pixels);
  let uv = goal;
  let distance = start;
  const { px } = spanSums(local, pixels, ray(camera, goal));
  for (let step = 0; step < REFINE_STEPS; step++) {
    const origin = add(camera.center, ray(camera, uv), distance);
    distance *= projectedSpans(camera, local, origin) / px;
    const seen = projectedCenter(camera, local, origin);
    uv = { x: uv.x + goal.x - seen.x, y: uv.y + goal.y - seen.y };
  }
  const direction = ray(camera, uv);
  return { direction, origin: add(camera.center, direction, distance) };
}

export function palmCenter(pixels: readonly Point[]): Point {
  const points = CENTER.map((i) => pixels[i] as Point);
  const mean = (read: (p: Point) => number) =>
    points.reduce((sum, p) => sum + read(p), 0) / points.length;
  return { x: mean((p) => p.x), y: mean((p) => p.y) };
}

export function anchored(
  camera: Camera,
  world: readonly Joint[],
  pixels: readonly Point[],
  lengths: readonly number[],
  bone?: Proportions,
) {
  const points = skeleton(camera, world, lengths, bone);
  const start = palmDistance(
    camera,
    points,
    pixels,
    ray(camera, palmCenter(pixels)),
  );
  if (!Number.isFinite(start)) return;
  const middle = centroid(CENTER.map((i) => points[i] as Joint));
  const local = points.map((p) => add(p, middle, -1));
  const { direction, origin } = refinePlacement(camera, local, pixels, start);
  if (!Number.isFinite(origin.x)) return;
  return { direction, points: local.map((p) => add(p, origin)) };
}

export function depthBias(rate = 0.02) {
  const seen = new Map<string, number>();
  return (key: string, raw: number) => {
    const previous = seen.get(key) ?? 0;
    const next = previous + (raw - previous) * rate;
    seen.set(key, next);
    return next;
  };
}

export type Smoother = ReturnType<typeof depthBias>;

function lowestTip(points: readonly Joint[]) {
  return Math.min(...TIPS.map((i) => (points[i] as Joint).y));
}

export function cueShift(
  points: readonly Joint[],
  tips: readonly (number | undefined)[] | undefined,
  weight: number,
) {
  const gaps = TIPS.flatMap((tip, i) => {
    const seen = tips?.[i];
    return seen === undefined ? [] : [seen - (points[tip] as Joint).y];
  });
  if (!gaps.length) return 0;
  const mean = gaps.reduce((sum, v) => sum + v, 0) / gaps.length;
  return clamp(-CUE_LIMIT_MM, CUE_LIMIT_MM, mean * weight);
}

export function alongRay(
  points: readonly Joint[],
  direction: Joint,
  distance: number,
) {
  return points.map((p) => add(p, direction, distance));
}

export function settle(
  points: readonly Joint[],
  direction: Joint,
  key: string,
  smooth?: Smoother,
) {
  if (!smooth || Math.abs(direction.y) < MIN_SLOPE) return 0;
  const raw = -lowestTip(points) / direction.y;
  return smooth(key, clamp(-BIAS_LIMIT_MM, BIAS_LIMIT_MM, raw));
}

export function place(
  camera: Camera,
  world: readonly Joint[],
  pixels: readonly Point[],
  bone: Proportions | undefined,
  options: {
    key: string;
    smooth?: Smoother;
    tipHeightMm?: readonly (number | undefined)[];
    cueWeight: number;
  },
) {
  const lengths = bone ? boneLengths(bone) : measuredLengths(world);
  const fit = anchored(camera, world, pixels, lengths, bone);
  if (!fit) return;
  const { direction } = fit;
  const settled = alongRay(
    fit.points,
    direction,
    settle(fit.points, direction, options.key, options.smooth),
  );
  if (Math.abs(direction.y) < MIN_SLOPE) return settled;
  const lift = cueShift(settled, options.tipHeightMm, options.cueWeight);
  return alongRay(settled, direction, lift / direction.y);
}
