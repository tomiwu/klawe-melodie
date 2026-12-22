import type { Joint, Point } from "../camera/types";
import { project, type Camera } from "./camera";

export type Pair = { world: Joint; pixel: Point };

const axes = ["x", "y", "z"] as const;
const rotationUnit = 1 / 600;
const maxRotation = Math.PI / 1800;
const tolerance = 4;

function spread(pairs: readonly Pair[]) {
  if (pairs.length < 4) return false;
  const mean = (axis: "x" | "z") =>
    pairs.reduce((sum, p) => sum + p.world[axis], 0) / pairs.length;
  const x = mean("x"),
    z = mean("z");
  let xx = 0,
    zz = 0,
    xz = 0;
  for (const { world } of pairs) {
    xx += (world.x - x) ** 2;
    zz += (world.z - z) ** 2;
    xz += (world.x - x) * (world.z - z);
  }
  return (
    xx >= pairs.length * 60 ** 2 && zz - xz ** 2 / xx >= pairs.length * 9 ** 2
  );
}

function error(camera: Camera, { world, pixel }: Pair) {
  const p = project(camera, world);
  return p.depth > 0 ? Math.hypot(pixel.x - p.x, pixel.y - p.y) : Infinity;
}

function validCenter({ x, y, z }: Joint) {
  return y > 40 && Math.hypot(x, y, z) < 3000;
}

function plausible(camera: Camera, pairs: readonly Pair[]) {
  return (
    validCenter(camera.center) &&
    pairs.every((pair) => Number.isFinite(error(camera, pair)))
  );
}

function viewpoints(camera: Camera) {
  const aim = (
    x: number,
    y: number,
    z: number,
    yaw = Math.atan2(-x, -68 - z),
  ) => ({
    ...camera,
    center: { x, y, z },
    angles: { x: Math.atan2(y, Math.hypot(x, z + 68)), y: yaw, z: 0 },
  });
  return [
    aim(0, 360, -490),
    aim(0, 600, -68, 0),
    aim(0, 600, -68, Math.PI),
    aim(0, 600, -68, Math.PI / 2),
    aim(0, 600, -68, -Math.PI / 2),
    aim(0, 360, 420, Math.PI),
    aim(0, 550, 350, Math.PI),
    aim(0, 180, 500, Math.PI),
    aim(-550, 350, -68),
    aim(550, 350, -68),
    aim(0, 180, -640),
    aim(-360, 450, -428),
    aim(360, 450, -428),
    aim(-360, 450, 292),
    aim(360, 450, 292),
  ];
}

function probes(camera: Camera) {
  const shifts = (key: "center" | "angles", step: number) =>
    axes.map((axis) => ({
      ...camera,
      [key]: { ...camera[key], [axis]: camera[key][axis] + step },
    }));
  return [
    ...shifts("center", 0.001),
    ...shifts("angles", 0.001 * rotationUnit),
  ];
}

function equations(
  camera: Camera,
  pairs: readonly Pair[],
  cutoff: number,
  samples = probes(camera),
) {
  const rows = samples.map(() => new Float64Array(samples.length + 1));
  for (const pair of pairs) {
    const weight = Math.max(0, 1 - (error(camera, pair) / cutoff) ** 2) ** 2;
    const base = project(camera, pair.world);
    const shifted = samples.map((c) => project(c, pair.world));
    for (const axis of ["x", "y"] as const) {
      const row = shifted.map((p) => (p[axis] - base[axis]) / 0.001);
      row.push(pair.pixel[axis] - base[axis]);
      accumulate(rows, row, weight);
    }
  }
  const roll = rows[5];
  if (roll && Math.abs(Math.cos(camera.angles.x)) < 1e-4)
    roll[5] = Number(roll[5]) + 1e-8;
  return rows;
}

function accumulate(rows: Float64Array[], row: number[], weight: number) {
  for (const [i, target] of rows.entries()) {
    const factor = weight * Number(row[i]);
    for (const [j, value] of row.entries())
      target[j] = Number(target[j]) + factor * value;
  }
}

function solve(rows: Float64Array[]) {
  for (const [i, pivot] of rows.entries()) {
    const scale = Number(pivot[i]);
    if (!(scale > 1e-9)) return null;
    pivot.forEach((v, j) => {
      pivot[j] = v / scale;
    });
    for (const row of rows) {
      if (row === pivot) continue;
      const factor = Number(row[i]);
      pivot.forEach((v, j) => {
        row[j] = Number(row[j]) - factor * v;
      });
    }
  }
  return rows.map((row) => Number(row[rows.length]));
}

function move(camera: Camera, delta: number[], online: boolean): Camera {
  const shift = delta.slice(0, 3);
  const turn = delta.slice(3).map((v) => v * rotationUnit);
  const scale = online
    ? Math.max(
        1,
        Math.hypot(...shift),
        turn.reduce((sum, v) => sum + Math.abs(v), 0) / maxRotation,
      )
    : 1;
  const add = (p: Joint, step: number[]) => ({
    x: p.x + Number(step[0]) / scale,
    y: p.y + Number(step[1]) / scale,
    z: p.z + Number(step[2]) / scale,
  });
  return {
    ...camera,
    center: add(camera.center, shift),
    angles: add(camera.angles, turn),
  };
}

export function supported(
  camera: Camera,
  pairs: readonly Pair[],
  limit: number,
) {
  const inliers = pairs.filter((pair) => error(camera, pair) <= limit);
  return inliers.length > pairs.length / 2 && spread(inliers);
}

function estimate(camera: Camera, pairs: readonly Pair[]) {
  const errors = pairs.map((pair) => error(camera, pair)).sort((a, b) => a - b);
  const cutoff = Math.max(
    tolerance,
    4 * Number(errors[Math.floor(errors.length / 2)]),
  );
  if (!spread(pairs.filter((pair) => error(camera, pair) < cutoff)))
    return null;
  const delta = solve(equations(camera, pairs, cutoff));
  return delta && { delta, cutoff };
}

function step(camera: Camera, pairs: readonly Pair[], online: boolean) {
  const trial = estimate(camera, pairs);
  if (!trial) return camera;
  const { delta, cutoff } = trial;
  if (!online) return descend(camera, pairs, delta, cutoff);
  if (!supported(move(camera, delta, false), pairs, tolerance * 2))
    return camera;
  const next = move(camera, delta, online);
  return improves(camera, next, pairs, cutoff) ? next : camera;
}

function improves(
  camera: Camera,
  next: Camera,
  pairs: readonly Pair[],
  cutoff: number,
) {
  return (
    plausible(next, pairs) &&
    score(next, pairs, cutoff) > score(camera, pairs, cutoff)
  );
}

function score(c: Camera, pairs: readonly Pair[], cutoff: number) {
  return pairs.reduce(
    (sum, pair) => sum + Math.max(0, 1 - (error(c, pair) / cutoff) ** 2) ** 3,
    0,
  );
}

function robustFit(camera: Camera, pairs: readonly Pair[]) {
  let pose = camera;
  for (let i = 0; i < 24; i++) {
    const next = step(pose, pairs, false);
    if (next === pose) break;
    pose = next;
  }
  if (supported(pose, pairs, tolerance)) return { ...pose };
}

function bestFit(
  seeds: Camera[],
  pairs: readonly Pair[],
  fit: (seed: Camera) => Camera | undefined,
  first?: Camera,
) {
  let best = first;
  const merit = (pose?: Camera) => (pose ? score(pose, pairs, tolerance) : -1);
  let support = merit(first);
  for (const seed of seeds) {
    if (support >= pairs.length - 1e-10) break;
    const candidate = fit(seed);
    const value = merit(candidate);
    if (value > support) {
      best = candidate;
      support = value;
    }
  }
  return best;
}

function search(
  camera: Camera,
  pairs: readonly Pair[],
  fit: (seed: Camera) => Camera | undefined,
) {
  const attempt = (seed: Camera) =>
    plausible(seed, pairs) ? fit(seed) : undefined;
  const first = attempt(camera);
  if (first && pairs.every((p) => error(camera, p) <= tolerance)) return first;
  return bestFit(viewpoints(camera), pairs, attempt, first);
}

export function fitPose(camera: Camera, pairs: readonly Pair[]): Camera {
  if (!validCenter(camera.center) || !spread(pairs)) return camera;
  return search(camera, pairs, (seed) => robustFit(seed, pairs)) ?? camera;
}

export function refinePose(camera: Camera, pairs: readonly Pair[]): Camera {
  return plausible(camera, pairs) ? step(camera, pairs, true) : camera;
}

function correction(camera: Camera, pairs: readonly Pair[], yawOnly: boolean) {
  const samples = probes(camera).filter((_, i) => !yawOnly || i < 3 || i === 4);
  const delta = solve(equations(camera, pairs, Infinity, samples));
  if (delta && yawOnly) return [...delta.slice(0, 3), 0, Number(delta[3]), 0];
  return delta;
}

function loss(camera: Camera, pairs: readonly Pair[], cutoff?: number) {
  if (cutoff) return -score(camera, pairs, cutoff);
  return pairs.reduce((sum, p) => sum + error(camera, p) ** 2, 0);
}

function descend(
  camera: Camera,
  pairs: readonly Pair[],
  delta: number[],
  cutoff?: number,
) {
  const before = loss(camera, pairs, cutoff);
  for (let scale = 1; scale >= 1 / 32; scale /= 2) {
    const next = move(
      camera,
      delta.map((v) => v * scale),
      false,
    );
    if (plausible(next, pairs) && loss(next, pairs, cutoff) < before)
      return next;
  }
  return camera;
}

export function iterate(
  camera: Camera,
  pairs: readonly Pair[],
  yawOnly = false,
) {
  let pose = camera;
  for (let i = 0; i < 20; i++) {
    const delta = correction(pose, pairs, yawOnly);
    if (!delta) return;
    if (Math.hypot(...delta) < 1e-6) break;
    const next = descend(pose, pairs, delta);
    if (next === pose) break;
    pose = next;
  }
  return pose;
}

export function fitRigid(
  camera: Camera,
  pairs: readonly Pair[],
  yawOnly = false,
) {
  const fit = (seed: Camera) => {
    const pose = iterate(seed, pairs, yawOnly);
    if (pose && pairs.every((pair) => error(pose, pair) <= tolerance))
      return pose;
  };
  if (!validCenter(camera.center)) return;
  if (yawOnly) return plausible(camera, pairs) ? fit(camera) : undefined;
  return search(camera, pairs, fit);
}

export function poseDelta(current: Camera, next: Camera) {
  const shift = axes.map((axis) => next.center[axis] - current.center[axis]);
  const turn = axes.map((axis) => {
    const angle = next.angles[axis] - current.angles[axis];
    return Math.atan2(Math.sin(angle), Math.cos(angle));
  });
  return {
    shift,
    turn,
    mm: Math.hypot(...shift),
    degrees: (Math.hypot(...turn) * 180) / Math.PI,
  };
}

export type PoseDelta = ReturnType<typeof poseDelta>;

export function blend(current: Camera, delta: PoseDelta, alpha: number) {
  const steps = [...delta.shift, ...delta.turn.map((v) => v / rotationUnit)];
  return move(
    current,
    steps.map((v) => v * alpha),
    false,
  );
}

export function smoothPose(current: Camera, next: Camera) {
  const delta = poseDelta(current, next);
  if (delta.mm < 1 && delta.degrees < 0.2) return current;
  const slow = Math.max(1, (delta.mm * 0.35) / 3, delta.degrees * 0.35);
  return blend(current, delta, 0.35 / slow);
}
