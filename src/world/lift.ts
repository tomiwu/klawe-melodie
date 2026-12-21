import type { Point, TrackedHand } from "../camera/types";
import { handKey, identityOf } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import type { Hand, Id } from "../tracking/session";
import { backProject, ray, type Camera } from "./camera";
import { board, keyContact, pitchMm, toStage } from "./keys";
import { blendPose } from "./pose-blend";
import { pixel } from "./registration";
import { place, TIPS, type Smoother } from "./rigid-hand";

const keys = board();

function under(p: ReturnType<typeof toStage>) {
  const x = (p.x - 4) * pitchMm;
  return keys.find((k) => {
    if (Math.abs(x - k.x) > k.width / 2) return false;
    const q = keyContact(k.midi, p, 0);
    return Math.abs(q.x - p.x) + Math.abs(q.z - p.z) < 0.015;
  });
}

function floor(camera: Camera, p: Point) {
  const raised = toStage(backProject(camera, p, 11));
  const black = under(raised);
  if (black?.black) return { height: 11, midi: black.midi };
  const white = under(toStage(backProject(camera, p, 0)));
  return { height: 0, midi: white?.midi ?? null };
}

const CUE_WEIGHT = 0.3;

function worldOf(h: TrackedHand) {
  return h.world && blendPose(h.world, h.cue?.pose);
}

function rigidJoints(
  camera: Camera,
  h: TrackedHand,
  bone: Proportions | undefined,
  smooth?: Smoother,
) {
  const world = worldOf(h);
  const { image } = h;
  if (world?.length !== 21 || image?.length !== 21) return;
  const placed = place(
    camera,
    world,
    image.map((p) => pixel(camera, p)),
    bone,
    {
      key: handKey(h),
      smooth,
      tipHeightMm: h.cue?.tipHeightMm,
      cueWeight: CUE_WEIGHT,
    },
  );
  return placed?.map(toStage);
}

function sideOf(joints: Point[], fallback: Hand["side"]) {
  const span = (joints[17]?.x ?? 0) - (joints[5]?.x ?? 0);
  return Math.abs(span) < 0.35 ? fallback : span > 0 ? "R" : "L";
}

export function liftJoint(
  camera: Camera,
  uv: Point,
  heightMm: number,
  insetMm = 0,
) {
  const y = insetMm ? heightMm + ray(camera, uv).y * insetMm : heightMm;
  return toStage(backProject(camera, uv, Math.max(0, y)));
}

function planar(camera: Camera, p: Point) {
  const uv = pixel(camera, p);
  return liftJoint(camera, uv, floor(camera, uv).height);
}

export function lift(
  camera: Camera,
  h: TrackedHand,
  bone?: Proportions,
  smooth?: Smoother,
): Hand {
  const rigid = rigidJoints(camera, h, bone, smooth);
  const joints = rigid ?? (h.image ?? []).map((p) => planar(camera, p));
  const side = sideOf(joints, h.side);
  const tips = h.tips.map((p, i) => ({
    measured: rigid?.[TIPS[i] as number] ?? planar(camera, p),
    under: floor(camera, pixel(camera, p)).midi,
    side,
    finger: (i + 1) as Id["finger"],
  }));
  return {
    side,
    ...identityOf(h),
    state: "tracked",
    scale: 4,
    joints,
    tips,
  };
}
