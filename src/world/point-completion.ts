import { Vector3 } from "three";
import type { Joint } from "../camera/types";
import { keyAt, keyPatches, type Key } from "./keys";
import type { PointCloud } from "./point-cloud";

export type PointSamples = Pick<PointCloud, "positionsMm" | "rgb">;
export interface Completion {
  generated: PointSamples;
  observed: PointCloud;
}

const spacing = 3;
const support = 16;
const blackFront = keyAt(61).top[0] as Joint;
const cell = (x: number, z: number) =>
  Math.floor(x / support) + 1024 * Math.floor(z / support);
const offsets = [-1024, 0, 1024].flatMap((row) => [row - 1, row, row + 1]);
type Sample = Joint & { index: number };
type Accept = (sample: Sample) => boolean;

function indexPoints(positions: Float32Array) {
  const cells = new Map<number, Sample[]>();
  for (let i = 0; i < positions.length; i += 3) {
    const { x, y, z } = new Vector3().fromArray(positions, i);
    const id = cell(x, z);
    const bucket = cells.get(id) ?? [];
    bucket.push({ x, y, z, index: i });
    cells.set(id, bucket);
  }
  return cells;
}

function distanceSquared(a: Joint, b: Joint) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

function neighborhood(positions: Float32Array) {
  const cells = indexPoints(positions);
  return (p: Joint, accept: Accept) => {
    const id = cell(p.x, p.z);
    let best = support ** 2;
    let source: Sample | undefined;
    for (const offset of offsets) {
      for (const sample of cells.get(id + offset) ?? []) {
        const distance = distanceSquared(p, sample);
        if (distance >= best || !accept(sample)) continue;
        best = distance;
        source = sample;
      }
    }
    return source;
  };
}

function generator(observed: PointCloud) {
  const nearest = neighborhood(observed.positionsMm);
  const positions: number[] = [];
  const colors: number[] = [];
  const occupied = new Set<number>();
  function add(p: Joint, sample: Sample | undefined) {
    if (!sample || distanceSquared(p, sample) < 2.1 ** 2) return;
    const voxel =
      Math.round(p.x / spacing) +
      1024 * (Math.round(p.z / spacing) + 1024 * Math.round(p.y / spacing));
    if (occupied.has(voxel)) return;
    occupied.add(voxel);
    positions.push(p.x, p.y, p.z);
    colors.push(...observed.rgb.subarray(sample.index, sample.index + 3));
  }
  return {
    add,
    nearest,
    result: () => ({
      observed,
      generated: {
        positionsMm: new Float32Array(positions),
        rgb: new Uint8Array(colors),
      },
    }),
  };
}

type Generator = ReturnType<typeof generator>;
type Patch = ReturnType<typeof keyPatches>[number];

function inside(p: Sample, patch: Patch) {
  return (
    p.x >= patch.left &&
    p.x <= patch.right &&
    p.z >= patch.far &&
    p.z <= patch.near
  );
}

function fillPatch(g: Generator, patch: Patch) {
  for (let z = patch.far + spacing / 2; z < patch.near; z += spacing) {
    const row = patch.point(patch.left, z);
    const accept = (p: Sample) => Math.abs(p.y - row.y) < 3 && inside(p, patch);
    for (let x = patch.left + spacing / 2; x < patch.right; x += spacing) {
      const p = { ...row, x };
      g.add(p, g.nearest(p, accept));
    }
  }
}

function handSurface(g: Generator, p: Vector3, center: Vector3) {
  if (p.y < 0) return;
  const above = (q: Sample) =>
    q.y > (q.z < blackFront.z ? blackFront.y : 0) + 3;
  const source = g.nearest(p, above) ?? g.nearest(center, above);
  g.add(p, source);
}

function perpendicular(axis: Vector3) {
  const u =
    Math.abs(axis.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  return u.cross(axis).normalize();
}

function finger(g: Generator, a: Vector3, b: Vector3, tip: boolean) {
  const axis = b.clone().sub(a);
  const steps = Math.ceil(axis.length() / spacing);
  if (!steps || steps > 30) return;
  axis.normalize();
  const u = perpendicular(axis);
  const v = new Vector3().crossVectors(axis, u);
  const radius = tip ? 5.5 : 7;
  for (let i = 0; i <= steps; i++) {
    const center = a.clone().lerp(b, i / steps);
    ring(g, center, u, v, radius);
  }
}

function ring(
  g: Generator,
  center: Vector3,
  u: Vector3,
  v: Vector3,
  radius: number,
) {
  for (let j = 0; j < 12; j++) {
    const angle = (j * Math.PI) / 6;
    const p = center
      .clone()
      .addScaledVector(u, radius * Math.cos(angle))
      .addScaledVector(v, radius * Math.sin(angle));
    handSurface(g, p, center);
  }
}

function palm(g: Generator, wrist: Vector3, a: Vector3, b: Vector3) {
  const normal = a.clone().sub(wrist).cross(b.clone().sub(wrist)).normalize();
  const steps = Math.ceil(
    Math.max(a.distanceTo(wrist), b.distanceTo(wrist)) / spacing,
  );
  if (steps > 50) return;
  for (let i = 1; i <= steps; i++) {
    const start = wrist.clone().lerp(a, i / steps);
    const end = wrist.clone().lerp(b, i / steps);
    const across = Math.ceil(start.distanceTo(end) / spacing);
    for (let j = 0; j < across; j++) {
      const center = start.clone().lerp(end, j / across);
      for (const side of [-9, 9])
        handSurface(g, center.clone().addScaledVector(normal, side), center);
    }
  }
}

function fillHand(g: Generator, joints: readonly Joint[]) {
  if (joints.length !== 21) return;
  const points = joints.map((p) => new Vector3().copy(p));
  const at = (i: number) => points[i] as Vector3;
  finger(g, at(0), at(1), false);
  for (const tip of [4, 8, 12, 16, 20])
    for (let i = tip - 2; i <= tip; i++) finger(g, at(i - 1), at(i), i === tip);
  for (const i of [5, 9, 13]) palm(g, at(0), at(i), at(i + 4));
}

export function completePoints(
  observed: PointCloud,
  handsMm: readonly (readonly Joint[])[],
  keys: readonly Key[],
): Completion {
  const g = generator(observed);
  for (const key of keys)
    for (const patch of keyPatches(key)) fillPatch(g, patch);
  for (const joints of handsMm) fillHand(g, joints);
  return g.result();
}
