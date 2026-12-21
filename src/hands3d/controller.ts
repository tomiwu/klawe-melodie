import { Quaternion, Vector3 } from "three";
import type { Joint } from "../camera/types";
import type { Hand } from "../tracking/session";
import { pitchMm } from "../world/keys";
import { clamp, coupled, LIMITS } from "./kinematics";
import { palm } from "./palm";
import { proportions } from "./scan";

export type Digit = { flexion: number; splay: number };
export type HandControl = {
  wrist: Vector3;
  orientation: Quaternion;
  measured?: Vector3[][];
  fingers: [Digit, Digit, Digit, Digit];
  thumb: { opposition: number; tuck: number; curl: number };
  arch: number;
};

function knuckle(hand: Hand, index: number) {
  return (
    hand.joints[index * 4 + 1] ?? {
      x:
        (hand.tips[2]?.measured.x ?? 0) +
        (index - 2) * 0.7 * (hand.side === "R" ? 1 : -1),
      y: 1.6,
      z: 3.9,
    }
  );
}

function digit(hand: Hand, index: number) {
  const base = knuckle(hand, index);
  const delta = new Vector3()
    .copy(hand.tips[index]?.measured ?? base)
    .sub(base);
  const span =
    hand.profile?.fingersMm[index] ?? [0, 78, 84, 78, 64][index] ?? 78;
  const extension = clamp((delta.length() * pitchMm) / span, [0, 1]);
  return {
    flexion: clamp(2 * Math.acos(extension), LIMITS.pip),
    splay: clamp(Math.atan2(delta.x, -delta.z), LIMITS.chordAbduction),
  };
}

function thumbAngle(hand: Hand) {
  const tip = hand.tips[0]?.measured;
  const base = hand.joints[2];
  return base && tip ? Math.atan2(tip.x - base.x, base.z - tip.z) : 0;
}

function measuredChains(hand: Hand, wrist: Vector3) {
  if (!hand.cloudAnchored || !hand.profile) return;
  const size = proportions(hand.joints, pitchMm);
  if (!size) return;
  const profile = hand.profile;
  const width = profile.widthMm / size.widthMm;
  const length = profile.lengthMm / size.lengthMm;
  const middle = hand.joints[9] as Joint;
  const center = wrist.clone().lerp(middle, length);
  return profile.fingersMm.map((mm, i) => {
    const start = i * 4 + 1;
    const base = hand.joints[start] as Joint;
    const anchor = new Vector3()
      .subVectors(base, middle)
      .multiplyScalar(width)
      .add(center);
    const ratio = mm / (size.fingersMm[i] as number);
    return hand.joints
      .slice(start, start + 4)
      .map((p) =>
        new Vector3().subVectors(p, base).multiplyScalar(ratio).add(anchor),
      );
  });
}

export function control(hand: Hand, tuck: number, curl: number): HandControl {
  const wrist = new Vector3();
  if (hand.joints[0]) wrist.copy(hand.joints[0]);
  const measured = measuredChains(hand, wrist);
  const height = knuckle(hand, 2).y;
  const outer = (knuckle(hand, 1).y + knuckle(hand, 4).y) / 2;
  return {
    wrist,
    measured,
    orientation: palm(hand.joints, measured ? hand.side : undefined),
    fingers: [digit(hand, 1), digit(hand, 2), digit(hand, 3), digit(hand, 4)],
    thumb: { opposition: thumbAngle(hand), tuck, curl },
    arch: clamp(height - outer, [-0.1, 0.25]),
  };
}

export function fingerSeed(
  { flexion, splay }: Digit,
  segments: Vector3[],
  down: Vector3,
) {
  const [pip, dip] = coupled(flexion) as [number, number];
  const base = (segments[1] as Vector3).clone();
  const u = (segments[4] as Vector3)
    .clone()
    .sub(base)
    .projectOnPlane(down)
    .normalize()
    .applyAxisAngle(down, splay);
  const hinge = u.clone().cross(down).normalize();
  const lead = 0.45 - pip * 0.55;
  const angles = [lead, lead + pip, lead + pip + dip];
  angles.forEach((angle, i) => {
    const length = (segments[i + 1] as Vector3).distanceTo(
      segments[i + 2] as Vector3,
    );
    base.addScaledVector(u.clone().applyAxisAngle(hinge, angle), length);
  });
  return base;
}
