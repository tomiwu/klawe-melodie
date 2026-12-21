import { Color, Vector3 } from "three";
import type { DepthPair } from "../camera/depth";
import { handKey, type Joint } from "../camera/types";
import type { WilorHand, WilorResult } from "../camera/wilor-signal";
import type { Hand } from "../tracking/session";
import { toWorld } from "../world/keys";
import { handPoints, palmColor } from "../world/point-cloud";
import type { HandPatch } from "../world/refinement";
import { bindMano, similarity, type Surface } from "./mano";

export interface ManoProfile {
  mesh: Surface;
  binding: ReturnType<typeof bindMano>;
  betas: readonly number[];
  scale: number;
  offset: Vector3;
  color: Color;
  frames: number;
}

function skinOffset(points: Float32Array, vertices: Float32Array) {
  const cloud = handPoints();
  for (let i = 0; i < points.length; i += 3)
    cloud.add(new Vector3().fromArray(points, i));
  const differences: Vector3[] = [];
  const p = new Vector3();
  for (let i = 0; i < vertices.length; i += 12) {
    p.fromArray(vertices, i);
    const q = cloud.nearestHand(p);
    if (q && p.distanceToSquared(q) < 144)
      differences.push(new Vector3().subVectors(q, p));
  }
  const median = (axis: keyof Joint) => {
    const values = differences.map((v) => v[axis]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 0;
  };
  return new Vector3(median("x"), median("y"), median("z")).clampLength(0, 8);
}

function difference(mesh: Surface, mean: readonly number[]) {
  return (
    mesh.betas?.reduce((sum, b, i) => sum + (b - Number(mean[i])) ** 2, 0) ??
    Infinity
  );
}

function shape(previous: ManoProfile, mesh: Surface, mix: number) {
  const prior = previous.betas;
  const betas =
    mesh.betas?.map((v, i) => v * mix + (prior[i] ?? v) * (1 - mix)) ?? prior;
  const keep = difference(previous.mesh, betas) <= difference(mesh, betas);
  return { mesh: keep ? previous.mesh : mesh, betas };
}

function valid(hand: WilorHand): hand is Surface {
  return (
    hand.confidence >= 0.5 &&
    hand.vertices?.length === 778 &&
    hand.faces?.length === 1538
  );
}

function matching(pair: DepthPair, mesh: Surface) {
  const matches = pair.aligned.hands.filter(
    (h) => h.side === mesh.side && h.cloudAnchored,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function modelRequest(
  pair: DepthPair,
  patches: HandPatch[],
  result: WilorResult,
) {
  const candidates = result.hands.filter(valid);
  const models = candidates.flatMap((mesh) => {
    if (candidates.some((m) => m !== mesh && m.side === mesh.side)) return [];
    const hand = matching(pair, mesh);
    if (!hand) return [];
    const key = handKey(hand);
    const points = patches.find((p) => p.key === key)?.positionsMm;
    if (!points?.length) return [];
    const source = pair.frame.hands.find((h) => handKey(h) === key);
    const rgb = palmColor(pair.raster, source?.image ?? []);
    return [{ key, mesh, rgb, target: hand.joints.map(toWorld), points }];
  });
  return { captureId: pair.captureId, models };
}

export type ModelRequest = ReturnType<typeof modelRequest>;

function measure({
  mesh,
  target,
  points,
  key,
  rgb,
}: ModelRequest["models"][number]) {
  const binding = bindMano(mesh);
  const { scale } = similarity(
    binding.joints,
    target.map((p) => new Vector3().copy(p)),
  );
  if (!(scale >= 0.45 && scale <= 1.8)) return [];
  const vertices = new Float32Array(mesh.vertices.length * 3);
  binding.deform(target, scale, new Vector3(), vertices);
  return [
    {
      key,
      mesh,
      rgb,
      weights: binding.weights,
      scale,
      offset: skinOffset(points, vertices),
    },
  ];
}

export function prepareModels({ captureId, models }: ModelRequest) {
  return { captureId, samples: models.flatMap(measure) };
}

export type Measurements = ReturnType<typeof prepareModels>;

function skinTone(rgb?: number, previous?: ManoProfile) {
  return new Color(rgb ?? previous?.color ?? 0xffffff);
}

function refine(
  {
    mesh,
    weights,
    scale,
    offset: translation,
    rgb,
  }: Measurements["samples"][number],
  previous?: ManoProfile,
): ManoProfile {
  const offset = new Vector3().copy(translation);
  const color = skinTone(rgb, previous);
  if (!previous)
    return {
      binding: bindMano(mesh, weights),
      scale,
      offset,
      color,
      mesh,
      betas: mesh.betas ?? [],
      frames: 1,
    };
  const frames = previous.frames + 1;
  const mix = 1 / Math.min(frames, 24);
  const next = shape(previous, mesh, mix);
  return {
    ...next,
    binding:
      next.mesh === previous.mesh ? previous.binding : bindMano(mesh, weights),
    frames,
    scale: scale * mix + previous.scale * (1 - mix),
    offset: offset.lerp(previous.offset, 1 - mix),
    color: color.lerp(previous.color, 1 - mix),
  };
}

export const lockFrames = 4;

export function manoProfiles() {
  const profiles = new Map<string, ManoProfile>();
  const identity = (key: string, side: string) => `${key}:${side}`;
  function update({ samples }: Measurements) {
    for (const sample of samples) {
      const key = identity(sample.key, sample.mesh.side);
      profiles.set(key, refine(sample, profiles.get(key)));
    }
    return samples.length > 0;
  }
  return {
    update,
    locked: () =>
      profiles.size > 0 &&
      [...profiles.values()].every((p) => p.frames >= lockFrames),
    read: (hand: Hand) => profiles.get(identity(handKey(hand), hand.side)),
    clear: () => {
      profiles.clear();
    },
  };
}
