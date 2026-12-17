import {
  bounded,
  fit,
  project,
  unproject,
  type Homography,
  type Pair,
} from "../camera/homography";
import type { Point, Side } from "../camera/types";
import { keyX } from "../hand/layout";
import { distance, surface } from "./plane";
import type { Decision, Id } from "./session";

const proposed = {
  window: 40,
  maxPitchError: 0.7,
  maxSurfaceError: 0.4,
  maxStep: 0.06,
  minSpan: 2,
};

export type Refinement = Id & {
  onSeq: number;
  point: Point;
  pitch: number;
  targetX: number;
  targetZ: number | null;
  weight: number;
  before: number;
  after: number;
  depthBefore: number;
  depthAfter: number;
  scale: number;
  count: number;
  transform: Homography;
};

function prior(h: Homography) {
  return [0, 7.5, 15].flatMap((x) =>
    [-3, 0, 3].map((z) => ({ point: unproject(h, x, z), x, z, weight: 0.35 })),
  );
}

function observation(h: Homography, point: Point, pitch: number) {
  const x = keyX(pitch);
  if (x === null) return null;
  const p = { ...project(h, point), y: 0 };
  const contact = surface(pitch, p);
  const error = Math.abs(p.x - x);
  if (
    error > proposed.maxPitchError ||
    distance(p, contact) > proposed.maxSurfaceError
  )
    return null;
  return {
    point,
    x,
    z: contact.z,
    constrainDepth: contact.z !== p.z,
    weight: Math.min(1, 0.25 / Math.max(0.01, error)),
  };
}

function companion(
  h: Homography,
  tips: readonly Point[],
  side: Side,
  { chosen, pitch }: Decision,
) {
  if (chosen?.side !== side) return null;
  const point = tips[chosen.finger - 1];
  return point && observation(h, point, pitch);
}

function span(
  h: Homography,
  tips: readonly Point[],
  side: Side,
  { point, x }: Pair,
  held: Decision[],
) {
  let widest = proposed.minSpan;
  let ratio: number | null = null;
  for (const d of held) {
    const match = companion(h, tips, side, d);
    if (!match || Math.abs(match.x - x) < widest) continue;
    const measured = project(h, point).x - project(h, match.point).x;
    widest = Math.abs(match.x - x);
    ratio = (x - match.x) / measured;
  }
  return ratio;
}

function updateScale(scale: number, ratio: number | null) {
  if (ratio === null) return scale;
  const target = 4 * Math.max(0.85, Math.min(1.15, ratio));
  return scale + 0.15 * (target - scale);
}

export function refinement(initial: Homography) {
  let transform = initial;
  let controls = prior(initial);
  let samples: Pair[] = [];
  const sizes = { L: 4, R: 4 };
  let count = 0;
  function rebase(h: Homography) {
    controls = prior(h);
    const next = samples.length ? fit([...controls, ...samples]) : null;
    transform = next ? bounded(transform, next, controls, proposed.maxStep) : h;
  }
  function add(
    d: Decision,
    tips: readonly Point[],
    held: Decision[],
  ): Refinement | undefined {
    const id = d.chosen;
    if (!id) return;
    const point = tips[id.finger - 1];
    if (!point) return;
    const sample = observation(transform, point, d.pitch);
    if (!sample) return;
    const before = project(transform, point);
    const ratio = span(transform, tips, id.side, sample, held);
    const window = [...samples, sample].slice(-proposed.window);
    const next = fit([...controls, ...window]);
    if (!next) return;
    samples = window;
    transform = bounded(
      transform,
      next,
      [...controls, sample],
      proposed.maxStep,
    );
    sizes[id.side] = updateScale(sizes[id.side], ratio);
    const after = project(transform, point);
    return {
      ...id,
      onSeq: d.onSeq,
      point,
      pitch: d.pitch,
      targetX: sample.x,
      targetZ: sample.constrainDepth ? sample.z : null,
      weight: sample.weight,
      before: before.x,
      after: after.x,
      depthBefore: before.z,
      depthAfter: after.z,
      scale: sizes[id.side],
      count: ++count,
      transform,
    };
  }
  return {
    add,
    rebase,
    transform: () => transform,
    scale: (side: Side) => sizes[side],
  };
}
