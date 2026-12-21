import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import type { Joint, Point, TrackedHand } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import { nominal, orient, project, type Camera } from "./camera";
import { pitchMm, toWorld } from "./keys";
import { lift } from "./lift";
import {
  boneLengths,
  cueShift,
  depthBias,
  measuredLengths,
  PARENT,
  palmCoordinates,
  place,
  settle,
  TIPS,
} from "./rigid-hand";

const bone: Proportions = {
  widthMm: 70,
  lengthMm: 82,
  fingersMm: [62, 70, 76, 70, 54],
};
const source = fixtureFrame(0, 3000).hands[1] as TrackedHand;

function turn(a: number, b: number, angle: number): [number, number] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [a * c - b * s, a * s + b * c];
}

function unorient(camera: Camera, v: Joint): Joint {
  const { angles, mirrored } = camera;
  const [forward, across] = turn(v.z, v.x, -angles.y);
  const [up, depth] = turn(v.y, forward, -angles.x);
  const [side, high] = turn(across, up, -angles.z);
  return { x: mirrored ? side : -side, y: -high, z: depth };
}

function rotateAbout(world: readonly Joint[], angle: number) {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return world.map((p) => ({
    x: p.x * c + p.z * s,
    y: p.y,
    z: p.z * c - p.x * s,
  }));
}

function tilt(world: readonly Joint[], angle: number) {
  return world.map((p) => {
    const [y, z] = turn(p.y, p.z, angle);
    return { x: p.x, y, z };
  });
}

function viewed(camera: Camera, world: readonly Joint[], shift: Point) {
  const image = (source.image ?? []).map((p) => ({
    x: p.x + shift.x,
    y: p.y + shift.y,
    z: 0,
  }));
  return { ...source, world, image } as TrackedHand;
}

function lengthsOf(joints: readonly Joint[]) {
  return PARENT.map((parent, i) => {
    const a = joints[i] as Joint;
    const b = joints[parent];
    return b ? pitchMm * Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : 0;
  });
}

function spanMm(joints: readonly Joint[], a: number, b: number) {
  const p = joints[a] as Joint;
  const q = joints[b] as Joint;
  return pitchMm * Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

const cameras = [true, false].flatMap((mirrored) =>
  [
    { x: 0.45, y: 0, z: 0 },
    { x: 0.9, y: 0.2, z: -0.1 },
    { x: 0.3, y: -0.35, z: 0.2 },
  ].map((angles) => ({ ...nominal(1280, 720, mirrored), angles })),
);

it("keeps every locked bone length constant under rotation and translation", () => {
  const expected = boneLengths(bone);
  [5, 13, 17].forEach((i) => {
    const at = palmCoordinates(i, bone);
    expected[i] = Math.hypot(at.forward, at.across);
  });
  const base = source.world ?? [];
  for (const camera of cameras) {
    for (let step = 0; step < 6; step++) {
      const world = tilt(rotateAbout(base, 0.5 * step), 0.2 * step);
      const hand = viewed(camera, world, { x: 0.03 * step, y: -0.02 * step });
      const joints = lift(camera, hand, bone).joints;
      lengthsOf(joints).forEach((mm, i) => {
        expect(mm).toBeCloseTo(expected[i] as number, 6);
      });
      expect(spanMm(joints, 5, 17)).toBeCloseTo(bone.widthMm, 6);
      expect(spanMm(joints, 0, 9)).toBeCloseTo(bone.lengthMm, 6);
    }
  }
});

it("keeps the measured bone lengths when no scan exists", () => {
  const base = source.world ?? [];
  const expected = measuredLengths(base);
  for (const camera of cameras) {
    const world = tilt(rotateAbout(base, 1.1), 0.4);
    const hand = viewed(camera, world, { x: 0.05, y: 0.01 });
    lengthsOf(lift(camera, hand).joints).forEach((mm, i) => {
      expect(mm).toBeCloseTo(expected[i] as number, 6);
    });
  }
});

it("splits the locked finger and palm lengths into constant bones", () => {
  const lengths = boneLengths(bone);
  expect(lengths[0]).toBe(0);
  expect(lengths[9]).toBe(bone.lengthMm);
  [1, 5, 9, 13, 17].forEach((start, finger) => {
    const chain = (lengths[start + 1] ?? 0) + (lengths[start + 2] ?? 0);
    const total = chain + (lengths[start + 3] ?? 0);
    expect(total).toBeCloseTo(bone.fingersMm[finger] as number, 9);
  });
});

it("rebuilds a hand placed in keyboard space from its world landmarks", () => {
  const lengths = boneLengths(bone);
  const directions = measuredLengths(source.world ?? []).map((_, i) => {
    const from = (source.world ?? [])[PARENT[i] as number];
    const to = (source.world ?? [])[i] as Joint;
    if (!from) return { x: 0, y: 0, z: 0 };
    const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
    const n = Math.hypot(d.x, d.y, d.z);
    return { x: d.x / n, y: d.y / n, z: d.z / n };
  });
  for (const camera of cameras) {
    const truth: Joint[] = [{ x: 20, y: 40, z: -60 }];
    const forward = orient(camera, directions[9] as Joint);
    const side = orient(camera, { x: 1, y: 0, z: 0 });
    const lean = side.x * forward.x + side.y * forward.y + side.z * forward.z;
    const across = {
      x: side.x - forward.x * lean,
      y: side.y - forward.y * lean,
      z: side.z - forward.z * lean,
    };
    const norm = Math.hypot(across.x, across.y, across.z);
    for (let i = 1; i < 21; i++) {
      const parent = truth[PARENT[i] as number] as Joint;
      const palm = PARENT[i] === 0 && [5, 9, 13, 17].includes(i);
      const at = palmCoordinates(i, bone);
      const d = palm ? forward : orient(camera, directions[i] as Joint);
      const length = palm ? at.forward : (lengths[i] as number);
      const k = palm ? at.across / norm : 0;
      truth.push({
        x: parent.x + d.x * length + across.x * k,
        y: parent.y + d.y * length + across.y * k,
        z: parent.z + d.z * length + across.z * k,
      });
    }
    const world = truth.map((p, i) => {
      const parent = truth[Math.max(0, PARENT[i] ?? 0)] as Joint;
      return unorient(camera, {
        x: (p.x - parent.x) / 1000,
        y: (p.y - parent.y) / 1000,
        z: (p.z - parent.z) / 1000,
      });
    });
    const chain: Joint[] = [{ x: 0, y: 0, z: 0 }];
    for (let i = 1; i < 21; i++) {
      const parent = chain[PARENT[i] as number] as Joint;
      const w = world[i] as Joint;
      chain.push({ x: parent.x + w.x, y: parent.y + w.y, z: parent.z + w.z });
    }
    const image = truth.map((p) => {
      const q = project(camera, p);
      return { x: q.x / camera.width, y: q.y / camera.height, z: 0 };
    });
    const hand = { ...source, world: chain, image } as TrackedHand;
    const lifted = lift(camera, hand, bone).joints.map(toWorld);
    const error = lifted.map((p, i) => {
      const t = truth[i] as Joint;
      return Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z);
    });
    expect(Math.max(...error)).toBeLessThan(1);
  }
});

const onKeys = (p: Joint) => [0, 11 / pitchMm].includes(p.y);

it("falls back to the keyboard plane without landmarks or a usable palm", () => {
  const camera = cameras[0] as Camera;
  const flat = lift(camera, { ...source, world: undefined });
  expect(flat.joints.every(onKeys)).toBe(true);
  const collapsed = (source.image ?? []).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  const same = lift(camera, { ...source, image: collapsed });
  expect(same.joints.every(onKeys)).toBe(true);
  expect(same.tips).toHaveLength(5);
});

it("smooths the plane-contact bias slowly and never without a smoother", () => {
  const camera = cameras[0] as Camera;
  const pixels = (source.image ?? []).map((p) => ({
    x: p.x * camera.width,
    y: p.y * camera.height,
  }));
  const options = { key: "k", cueWeight: 0.3 };
  const plain = place(camera, source.world ?? [], pixels, bone, options);
  const again = place(camera, source.world ?? [], pixels, bone, options);
  expect(again).toEqual(plain);
  const smooth = depthBias(0.5);
  const first = place(camera, source.world ?? [], pixels, bone, {
    ...options,
    smooth,
  });
  const second = place(camera, source.world ?? [], pixels, bone, {
    ...options,
    smooth,
  });
  const lowest = (joints?: Joint[]) =>
    Math.min(...TIPS.map((i) => Math.abs((joints?.[i] as Joint).y)));
  expect(lowest(second)).toBeLessThan(lowest(first));
  expect(lowest(first)).toBeLessThan(lowest(plain));
});

it("averages the bias per key and limits it", () => {
  const smooth = depthBias(0.5);
  expect(smooth("a", 10)).toBe(5);
  expect(smooth("a", 10)).toBe(7.5);
  expect(smooth("b", -4)).toBe(-2);
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 500, z: 0 }));
  const down = { x: 0, y: -0.5, z: 0.8 };
  expect(settle(points, down, "limit", (_, raw) => raw)).toBe(40);
  expect(settle(points, { x: 0, y: 0.01, z: 1 }, "flat", (_, r) => r)).toBe(0);
  expect(settle(points, down, "none")).toBe(0);
});

it("moves toward the mean of the cued fingertips only", () => {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y: 10, z: 0 }));
  expect(cueShift(points, undefined, 0.3)).toBe(0);
  expect(cueShift(points, [undefined, undefined], 0.3)).toBe(0);
  expect(cueShift(points, [20, undefined, 40], 0.5)).toBeCloseTo(10);
  expect(cueShift(points, [500], 1)).toBe(40);
  expect(cueShift(points, [-500], 1)).toBe(-40);
});

it("places the knuckles at rigid palm coordinates", () => {
  expect(palmCoordinates(9, bone)).toEqual({ across: 0, forward: 82 });
  const wide = palmCoordinates(17, bone);
  expect(wide.across).toBe(35);
  expect(wide.forward).toBeCloseTo(0.93 * 82, 9);
  expect(palmCoordinates(5, bone).forward).toBe(wide.forward);
});
