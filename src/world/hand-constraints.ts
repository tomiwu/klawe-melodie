import type { Joint } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import type { PointCloud } from "./point-cloud";

function towards(a: Joint, b: Joint, fraction: number) {
  return {
    x: a.x + (b.x - a.x) * fraction,
    y: a.y + (b.y - a.y) * fraction,
    z: a.z + (b.z - a.z) * fraction,
  };
}

function distance(a: Joint, b: Joint) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function constrain(
  points: Joint[],
  i: number,
  j: number,
  target: number,
  tolerance: number,
  pin = false,
) {
  const a = points[i] as Joint;
  const b = points[j] as Joint;
  const length = distance(a, b);
  if (length < 0.001) return;
  const limit = Math.max(
    target * (1 - tolerance),
    Math.min(target * (1 + tolerance), length),
  );
  const shift = 1 - limit / length;
  if (!pin) points[i] = towards(a, b, shift / 2);
  points[j] = towards(b, a, pin ? shift : shift / 2);
}

const palmReach = [0.48, 0.96, 1, 0.98, 0.92];
const segments = [0.46, 0.31, 0.23];

function projectBones(
  points: Joint[],
  size: Proportions,
  spread: number,
  pin = false,
) {
  constrain(points, 5, 17, size.widthMm, spread);
  constrain(points, 0, 9, size.lengthMm, spread);
  size.fingersMm.forEach((length, finger) => {
    const base = finger * 4 + 1;
    if (!pin && finger !== 2)
      constrain(
        points,
        0,
        base,
        size.lengthMm * Number(palmReach[finger]),
        Math.max(0.15, spread),
      );
    segments.forEach((part, j) => {
      constrain(points, base + j, base + j + 1, length * part, spread, pin);
    });
  });
}

function match(p: Joint, nearest: NonNullable<PointCloud["nearestHand"]>) {
  const surface = nearest(p);
  if (!surface) return p;
  const d = distance(p, surface);
  return d > 3 ? towards(p, surface, 1 - 3 / d) : p;
}

export function constrainHand(
  points: Joint[],
  size: Proportions,
  spread: number,
  nearest?: PointCloud["nearestHand"],
) {
  for (let pass = 0; pass < 4; pass++) {
    if (nearest) points = points.map((p) => match(p, nearest));
    projectBones(points, size, spread);
  }
  for (let pass = 0; pass < 4; pass++) projectBones(points, size, spread);
  projectBones(points, size, spread, true);
  return points;
}
