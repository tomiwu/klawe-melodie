import type { Point, TrackedHand } from "../camera/types";
import type { Hand, Id } from "../tracking/session";
import { backProject, ray, type Camera } from "./camera";
import { board, keyContact, pitchMm, toStage } from "./keys";
import { pixel } from "./registration";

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

function heights(camera: Camera, h: TrackedHand) {
  const { x, z } = camera.angles;
  const relative =
    h.world?.map((p) => {
      const across = camera.mirrored ? p.x : -p.x;
      const up = across * Math.sin(z) - p.y * Math.cos(z);
      return 1000 * (up * Math.cos(x) - p.z * Math.sin(x));
    }) ?? [];
  const tips = relative.filter((_, i) => i > 0 && i % 4 === 0);
  const base = Math.min(...tips);
  return relative.map((v) => Math.max(0, Math.min(130, v - base)));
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

export function lift(camera: Camera, h: TrackedHand): Hand {
  const height = heights(camera, h);
  const at = (p: Point, i: number) => {
    const uv = pixel(camera, p);
    const base = floor(camera, uv);
    const y = Math.max(base.height, height[i] ?? 0);
    return { measured: liftJoint(camera, uv, y), under: base.midi };
  };
  const joints = (h.image ?? []).map((p, i) => at(p, i).measured);
  const side = sideOf(joints, h.side);
  const tips = h.tips.map((p, i) => ({
    ...at(p, 4 * (i + 1)),
    side,
    finger: (i + 1) as Id["finger"],
  }));
  return { side, state: "tracked", scale: 4, joints, tips };
}
