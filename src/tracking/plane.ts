import type { Detection } from "../camera/detect";
import { keyboardTransform, type Calibration } from "../camera/mapping";
import { project, type Homography } from "../camera/homography";
import type { Joint, Point, TrackedHand } from "../camera/types";
import { identityOf } from "../camera/types";
import { BLACK_PITCHES, WHITE_PITCHES, keyX } from "../hand/layout";
import { isBlackKey } from "../notes/colours";
import type { Hand, Id } from "./session";

const clamp = (x: number, low: number, high: number) =>
  Math.min(high, Math.max(low, x));
const pitches = [...BLACK_PITCHES, ...WHITE_PITCHES];
const centre = (pitch: number) => keyX(pitch) ?? -100;

export function surface(pitch: number, p: Joint): Joint {
  const x = centre(pitch);
  if (isBlackKey(pitch))
    return {
      x: clamp(p.x, x - 0.29, x + 0.29),
      y: 0.25 - 0.14,
      z: clamp(p.z, -2.99, 0.59),
    };
  const front = {
    x: clamp(p.x, x - 0.46, x + 0.46),
    y: -0.14,
    z: clamp(p.z, 0.61, 2.99),
  };
  const stem = {
    x: clamp(
      p.x,
      x - (isBlackKey(pitch - 1) ? 0.19 : 0.46),
      x + (isBlackKey(pitch + 1) ? 0.19 : 0.46),
    ),
    y: -0.14,
    z: clamp(p.z, -2.99, 2.99),
  };
  return distance(p, front) < distance(p, stem) ? front : stem;
}

export function distance(p: Joint, q: Joint) {
  return Math.hypot(p.x - q.x, p.z - q.z);
}

function under(p: Joint) {
  return pitches.find((n) => distance(p, surface(n, p)) < 0.011) ?? null;
}

export function plane(
  cal: Calibration | null,
  d: Detection | null,
  reflected: boolean,
) {
  return fromTransform(keyboardTransform(cal, d, reflected));
}

export function fromTransform(h: Homography) {
  return (p: Point, y = 0) => ({ ...project(h, p), y });
}

function sideOf(joints: Joint[], fallback: Hand["side"]) {
  const span = (joints[17]?.x ?? 0) - (joints[5]?.x ?? 0);
  return Math.abs(span) < 0.35 ? fallback : span > 0 ? "R" : "L";
}

export function measure(h: TrackedHand, map: ReturnType<typeof plane>): Hand {
  const image = h.image ?? [];
  const heights = image.map((p, i) => -(h.world?.[i]?.z ?? p.z) * 24);
  const base = Math.min(0, ...heights);
  const joints = image.map((p, i) => map(p, (heights[i] ?? 0) - base));
  const side = sideOf(joints, h.side);
  const tips = h.tips.map((p, i) => {
    const measured = map(p, joints[(i + 1) * 4]?.y);
    return {
      side,
      finger: (i + 1) as Id["finger"],
      measured,
      under: under(measured),
    };
  });
  return {
    side,
    ...identityOf(h),
    state: "tracked",
    scale: 4,
    joints,
    tips,
  };
}
