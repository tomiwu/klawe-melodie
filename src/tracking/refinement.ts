import {
  bounded,
  fit,
  project,
  unproject,
  type Homography,
  type Pair,
} from "../camera/homography";
import type { Point } from "../camera/types";
import { keyX } from "../hand/layout";
import { distance, surface } from "./plane";
import type { Decision, Id } from "./session";

const proposed = {
  window: 40,
  maxPitchError: 0.7,
  maxSurfaceError: 0.4,
  maxStep: 0.06,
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

export function refinement(initial: Homography) {
  let transform = initial;
  let controls = prior(initial);
  let samples: Pair[] = [];
  let count = 0;
  function rebase(h: Homography) {
    controls = prior(h);
    const next = samples.length ? fit([...controls, ...samples]) : null;
    transform = next ? bounded(transform, next, controls, proposed.maxStep) : h;
  }
  function add(d: Decision, tips: readonly Point[]): Refinement | undefined {
    const id = d.chosen;
    if (!id) return;
    const point = tips[id.finger - 1];
    if (!point) return;
    const sample = observation(transform, point, d.pitch);
    if (!sample) return;
    const before = project(transform, point);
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
      scale: 4,
      count: ++count,
      transform,
    };
  }
  return {
    add,
    rebase,
    transform: () => transform,
  };
}
