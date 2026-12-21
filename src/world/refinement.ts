import type { DepthPair } from "../camera/depth";
import { handMask } from "../camera/hand-mask";
import { handKey, type Joint } from "../camera/types";
import { environmentCloud } from "./environment-cloud";
import { toWorld } from "./keys";
import { playingZone } from "./playing-zone";
import { eachPixel, type PixelCloud } from "./point-cloud";
import type { PointSamples } from "./point-completion";

export function frameData(pair: DepthPair) {
  const { captureId, capturedAtMs, camera, mask, frame, pixels } = pair;
  const { width, height, offsets, rect, positionsMm, rgb } = pixels;
  const admitted = playingZone(new Map(), pair.aligned.hands, capturedAtMs);
  const hands = Array.from(admitted.values(), ({ hand }) => hand);
  return {
    captureId,
    capturedAtMs,
    camera,
    mask,
    frame,
    hands,
    pixels: { width, height, offsets, rect, positionsMm, rgb },
  };
}

type Frame = ReturnType<typeof frameData>;
export type HandPatch = PointSamples & {
  key: string;
  joints: Joint[];
  indices: Uint8Array;
};

function samples(cloud?: PointSamples) {
  if (cloud) return { positionsMm: cloud.positionsMm, rgb: cloud.rgb };
}

function distance(a: Joint, b: Joint) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}

function closest(joints: Joint[], p: Joint) {
  let best = Infinity;
  let index = 0;
  joints.forEach((joint, i) => {
    const d = distance(joint, p);
    if (d < best) {
      index = i;
      best = d;
    }
  });
  return { index, best };
}

function pixel(cloud: PixelCloud, i: number) {
  const n = cloud.offsets[i] ?? -1;
  if (n < 0) return;
  const p = cloud.positionsMm;
  if (Number(p[n + 1]) <= 5) return;
  return {
    x: Number(p[n]),
    y: Number(p[n + 1]),
    z: Number(p[n + 2]),
    rgb: Array.from(cloud.rgb.subarray(n, n + 3)),
  };
}

type Sample = NonNullable<ReturnType<typeof pixel>>;
type History = Map<string, Sample>;

function blend(p: Sample, q?: Sample) {
  if (!q || distance(p, q) > 100) return p;
  if (p.rgb.some((c, i) => Math.abs(c - Number(q.rgb[i])) > 28)) return p;
  return {
    x: (p.x + q.x) / 2,
    y: (p.y + q.y) / 2,
    z: (p.z + q.z) / 2,
    rgb: p.rgb.map((c, i) => (c + Number(q.rgb[i])) / 2),
  };
}

function patch(key: string, joints: Joint[], past?: History) {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const history: History = new Map();
  function add(p: Sample, index: number) {
    const joint = joints[index] as Joint;
    const local = {
      x: p.x - joint.x,
      y: p.y - joint.y,
      z: p.z - joint.z,
      rgb: p.rgb,
    };
    const cell = [
      index,
      Math.round(local.x / 6),
      Math.round(local.y / 6),
      Math.round(local.z / 6),
    ].join();
    const filtered = blend(local, past?.get(cell));
    history.set(cell, filtered);
    positions.push(
      filtered.x + joint.x,
      filtered.y + joint.y,
      filtered.z + joint.z,
    );
    colors.push(...filtered.rgb);
    indices.push(index);
  }
  function finish(): HandPatch {
    return {
      key,
      joints,
      positionsMm: new Float32Array(positions),
      rgb: new Uint8Array(colors),
      indices: new Uint8Array(indices),
    };
  }
  return { add, finish, history, joints };
}

function patches(input: Frame, previous: Map<string, History>) {
  return input.hands.flatMap((hand) => {
    const key = handKey(hand);
    const source = input.frame.hands.find((h) => handKey(h) === key);
    if (!source || hand.joints.length !== 21) return [];
    const mask = handMask(input.pixels, [source]);
    return [
      { ...patch(key, hand.joints.map(toWorld), previous.get(key)), key, mask },
    ];
  });
}

function ownerOf(hands: ReturnType<typeof patches>, i: number, p: Joint) {
  return hands
    .filter((h) => h.mask[i])
    .map((h) => ({ h, ...closest(h.joints, p) }))
    .sort((a, b) => a.best - b.best)[0];
}

function addHandPoints(
  cloud: PixelCloud,
  hands: ReturnType<typeof patches>,
  i: number,
) {
  const p = pixel(cloud, i);
  if (!p) return;
  const owner = ownerOf(hands, i, p);
  if (!owner) return;
  const { h, index } = owner;
  h.add(p, index);
  for (const neighbor of [i + 1, i + cloud.width]) {
    addMidpoint(cloud, h, p, index, neighbor);
  }
}

function addMidpoint(
  cloud: PixelCloud,
  h: ReturnType<typeof patches>[number],
  p: Sample,
  index: number,
  neighbor: number,
) {
  if (!h.mask[neighbor]) return;
  const mid = blend(p, pixel(cloud, neighbor));
  if (mid !== p) h.add(mid, index);
}

export function sceneRefinement() {
  const environment = environmentCloud(true);
  let previous = new Map<string, History>();
  let last = -Infinity;
  return (input: Frame) => {
    const cloud = { ...input.pixels, heightAt: () => undefined };
    const { captureId, capturedAtMs, mask } = input;
    const scene = environment.update(input.camera, cloud, mask);
    if (capturedAtMs - last > 1000) previous.clear();
    last = capturedAtMs;
    const hands = patches(input, previous);
    eachPixel(
      cloud,
      (i) => {
        if (mask[i]) addHandPoints(cloud, hands, i);
      },
      cloud.rect,
    );
    previous = new Map(hands.map((h) => [h.key, h.history]));
    return {
      captureId,
      capturedAtMs,
      scene: { positionsMm: scene.positionsMm, rgb: scene.rgb },
      background: samples(environment.background()),
      learned: environment.learned(),
      hands: hands.map((h) => h.finish()),
    };
  };
}

export type RefinedFrame = ReturnType<ReturnType<typeof sceneRefinement>>;
