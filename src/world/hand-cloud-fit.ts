import {
  handKey,
  type HandFrame,
  type Joint,
  type Point,
} from "../camera/types";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand } from "../tracking/session";
import { project, type Camera } from "./camera";
import { constrainHand } from "./hand-constraints";
import { pitchMm, toStage, toWorld } from "./keys";
import { liftJoint } from "./lift";
import type { PointCloud } from "./point-cloud";

const insetMm = [15, 12, 10, 9, 8];

function thickness(index: number) {
  if (index === 1) return 15;
  if (index === 2) return 12;
  const part = index === 0 ? 0 : 1 + ((index - 1) % 4);
  return insetMm[part] as number;
}

function near(uv: Point, point?: Point) {
  return point && Math.hypot(uv.x - point.x, uv.y - point.y) < 0.04;
}

function offsets(
  camera: Camera,
  hand: Hand,
  surface: NonNullable<PointCloud["surfaceAt"]>,
  reference?: HandFrame,
) {
  const image = reference?.hands.find(
    (h) => handKey(h) === handKey(hand),
  )?.image;
  return hand.joints.map((point, i) => {
    const pixel = project(camera, toWorld(point));
    const uv = { x: pixel.x / camera.width, y: pixel.y / camera.height };
    if (reference && !near(uv, image?.[i])) return;
    const height = surface(uv) ?? (image?.[i] && surface(image[i]));
    if (height === undefined) return;
    const center = liftJoint(camera, pixel, height, thickness(i));
    if (Number.isFinite(center.x)) return center.y - point.y;
  });
}

type Offsets = (number | undefined)[];

function typical(values: Offsets) {
  const sorted = values.filter((v) => v !== undefined).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function fillChain(delta: Offsets, start: number, palm: number) {
  const end = start + 3;
  let left = start - 1;
  let from = palm;
  for (let i = start; i <= end; i++) {
    const next = delta[i];
    if (next === undefined) continue;
    for (let j = left + 1; j < i; j++)
      delta[j] = from + ((next - from) * (j - left)) / (i - left);
    left = i;
    from = next;
  }
  for (let i = left + 1; i <= end; i++) delta[i] = from;
}

function rejectSpikes(delta: Offsets, center: number) {
  const deviations = delta.map((v) =>
    v === undefined ? v : Math.abs(v - center),
  );
  const spread = typical(deviations) ?? 0;
  const limit = Math.max(24 / pitchMm, Math.min(65 / pitchMm, 5 * spread));
  delta.forEach((v, i) => {
    if (v !== undefined && Math.abs(v - center) > limit) delta[i] = undefined;
  });
}

function complete(delta: Offsets) {
  const center = typical(delta);
  if (center === undefined) return;
  rejectSpikes(delta, center);
  if (delta.filter((v) => v !== undefined).length < 3) return;
  const palm = typical([0, 1, 5, 9, 13, 17].map((i) => delta[i])) ?? center;
  delta[0] ??= palm;
  for (let start = 1; start < 21; start += 4) fillChain(delta, start, palm);
  return palm;
}

function regularize(
  points: Joint[],
  hand: Hand,
  camera: Camera,
  cloud: PointCloud,
) {
  const shallow = Math.sin(camera.angles.x) < 0.8;
  const spread = hand.profile ? 0 : shallow ? 0.15 : 0.5;
  return constrainHand(
    points,
    hand.profile ?? defaultProportions,
    spread,
    shallow ? cloud.nearestHand : undefined,
  ).map(toStage);
}

export function depthFit(
  hand: Hand,
  camera: Camera,
  cloud?: PointCloud,
  reference?: HandFrame,
) {
  if (!cloud?.surfaceAt || hand.joints.length !== 21) return;
  const delta = offsets(camera, hand, cloud.surfaceAt, reference);
  const palm = complete(delta);
  if (palm === undefined) return;
  const wrist = toWorld(hand.joints[0] as Joint);
  const depthWrist = liftJoint(
    camera,
    project(camera, wrist),
    wrist.y + palm * pitchMm,
  );
  const points = hand.joints.map((p, i) => {
    const pixel = project(camera, toWorld(p));
    const height = (p.y + Number(delta[i])) * pitchMm;
    return toWorld(liftJoint(camera, pixel, height));
  });
  return { joints: regularize(points, hand, camera, cloud), depthWrist };
}

export function fitCloud(
  hand: Hand,
  camera: Camera,
  cloud?: PointCloud,
  reference?: HandFrame,
) {
  return depthFit(hand, camera, cloud, reference)?.joints;
}
