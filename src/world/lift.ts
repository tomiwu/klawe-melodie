import type { HandCue, Point, TrackedHand } from "../camera/types";
import { identityOf } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import type { Hand, Id } from "../tracking/session";
import { foreshorten } from "./bone-perspective";
import { backProject, ray, type Camera } from "./camera";
import { board, keyContact, pitchMm, toStage } from "./keys";
import { blendPose } from "./pose-blend";
import { pixel } from "./registration";
import { palmPose } from "./palm-pose";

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

function cued(values: number[], cue?: HandCue) {
  const tips = cue?.tipHeightMm;
  if (!tips) return values;
  return values.map((v, i) => {
    const seen = i > 0 && i % 4 === 0 ? tips[i / 4 - 1] : undefined;
    if (seen === undefined) return v;
    return Math.max(0, Math.min(130, v + (seen - v) * CUE_WEIGHT));
  });
}

function worldOf(h: TrackedHand) {
  return h.world && blendPose(h.world, h.cue?.pose);
}

function heights(camera: Camera, h: TrackedHand) {
  const { x, z } = camera.angles;
  const relative =
    worldOf(h)?.map((p) => {
      const across = camera.mirrored ? p.x : -p.x;
      const up = across * Math.sin(z) - p.y * Math.cos(z);
      return 1000 * (up * Math.cos(x) - p.z * Math.sin(x));
    }) ?? [];
  const tips = relative.filter((_, i) => i > 0 && i % 4 === 0);
  const base = Math.min(...tips);
  return cued(
    relative.map((v) => Math.max(0, Math.min(130, v - base))),
    h.cue,
  );
}

function levels(camera: Camera, h: TrackedHand, bone?: Proportions) {
  const base = heights(camera, h);
  if (!bone) return base;
  const plane = (h.image ?? []).map((p, i) =>
    backProject(camera, pixel(camera, p), base[i] ?? 0),
  );
  return foreshorten(plane, base, bone);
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

function placed(camera: Camera, h: TrackedHand, bone?: Proportions) {
  const height = levels(camera, h, bone);
  const at = (p: Point, i: number) => {
    const uv = pixel(camera, p);
    const base = floor(camera, uv);
    const y = Math.max(base.height, height[i] ?? 0);
    return { measured: liftJoint(camera, uv, y), under: base.midi };
  };
  const joints = (h.image ?? []).map((p, i) => at(p, i).measured);
  return { joints, tips: h.tips.map((p, i) => at(p, 4 * (i + 1))) };
}

function rigid(camera: Camera, h: TrackedHand, profile: Proportions) {
  const joints = palmPose(camera, h, profile);
  if (!joints) return;
  const tips = h.tips.map((_, i) => {
    const measured = joints[4 * (i + 1)] as Hand["joints"][number];
    return { measured, under: under(measured)?.midi ?? null };
  });
  return { joints, tips };
}

export function lift(
  camera: Camera,
  h: TrackedHand,
  bone?: Proportions,
  locked?: Proportions,
): Hand {
  const { joints, tips: points } =
    (locked && rigid(camera, h, locked)) ?? placed(camera, h, bone);
  const side = sideOf(joints, h.side);
  const tips = points.map((p, i) => ({
    ...p,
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
