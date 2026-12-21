import { handKey, type HandFrame, type Joint } from "../camera/types";
import { proportions, type handScan, type Proportions } from "../hands3d/scan";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand, Output } from "../tracking/session";
import type { Camera } from "./camera";
import { fitCloud } from "./hand-cloud-fit";
import { pitchMm } from "./keys";
import type { PointCloud } from "./point-cloud";

export function handSizes() {
  return new Map<string, Proportions>();
}

function withProfile(hand: Hand, profile?: Proportions) {
  return profile && profile !== hand.profile ? { ...hand, profile } : hand;
}

function scanned(hand: Hand, scan?: ReturnType<typeof handScan>) {
  if (!scan || scan.scanning()) return hand;
  const profile = scan.estimate(hand.handId ?? hand.side, hand.playerId);
  return withProfile(hand, profile ?? defaultProportions);
}

function initialSize(
  sizes: ReturnType<typeof handSizes>,
  key: string,
  points: Joint[],
) {
  const size = proportions(points, pitchMm);
  if (size) sizes.set(key, size);
  return size;
}

function anchor(
  hand: Hand,
  joints: Joint[],
  profile = defaultProportions,
): Hand {
  const tips = hand.tips.map((t) => ({
    ...t,
    measured: joints[4 * t.finger] as Joint,
  }));
  return { ...hand, profile, joints, tips, cloudAnchored: true };
}

function align(
  hand: Hand,
  camera: Camera,
  sizes: ReturnType<typeof handSizes>,
  cloud?: PointCloud,
  reference?: HandFrame,
): Hand {
  const key = handKey(hand);
  const known = hand.profile ?? sizes.get(key);
  const joints = fitCloud(withProfile(hand, known), camera, cloud, reference);
  const sample = known ?? initialSize(sizes, key, joints ?? hand.joints);
  if (!joints) return withProfile(hand, sample);
  return anchor(hand, joints, sample);
}

export function alignDepth(
  output: Output | undefined,
  cloud: PointCloud | undefined,
  reference?: HandFrame,
  sizes = handSizes(),
  scan?: ReturnType<typeof handScan>,
) {
  const camera = output?.camera;
  if (!camera || !output.registered) return output;
  const hands = output.hands.map((hand) => {
    if (hand.state !== "tracked") return hand;
    return align(scanned(hand, scan), camera, sizes, cloud, reference);
  });
  if (hands.every((h, i) => h === output.hands[i])) return output;
  return {
    ...output,
    hands,
  };
}

export function liveDepth(capturedAtMs: number, now: number) {
  const age = now - capturedAtMs;
  return age >= 0 && age <= 1500;
}

type Correction = {
  capturedAtMs: number;
  source: Hand;
  delta: Joint[];
};

function difference(a: Joint, b: Joint) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function lengthMm(p: Joint) {
  return pitchMm * Math.hypot(p.x, p.y, p.z);
}

function shift(p: Joint, delta: Joint, gain = 1): Joint {
  return {
    x: p.x + delta.x * gain,
    y: p.y + delta.y * gain,
    z: p.z + delta.z * gain,
  };
}

function smoothDelta(next: Joint, previous?: Joint) {
  if (!previous) return next;
  const change = difference(next, previous);
  return shift(previous, change, Math.min(0.5, 8 / lengthMm(change)));
}

function compatible(hand: Hand, source: Hand) {
  if (source.side !== hand.side || hand.state !== "tracked") return false;
  if (hand.joints.length !== 21) return false;
  return hand.joints.every(
    (p, i) => lengthMm(difference(p, source.joints[i] as Joint)) <= 300,
  );
}

function offsets(source: Hand, fitted: Hand) {
  if (
    !fitted.cloudAnchored ||
    fitted.joints.length !== 21 ||
    source.joints.length !== 21
  )
    return;
  const delta = fitted.joints.map((p, i) =>
    difference(p, source.joints[i] as Joint),
  );
  if (delta.every((p) => lengthMm(p) <= 250)) return delta;
}

export function depthAnchors() {
  const corrections = new Map<string, Correction>();
  function lookup(hand: Hand, now: number) {
    const saved = corrections.get(handKey(hand));
    if (!saved || !liveDepth(saved.capturedAtMs, now)) return;
    if (compatible(hand, saved.source)) return saved;
  }
  function update(
    pose: Output,
    aligned: Output,
    capturedAtMs: number,
    now: number,
  ) {
    if (!liveDepth(capturedAtMs, now)) return;
    const present = new Set<string>();
    pose.hands.forEach((source, i) => {
      if (source.state !== "tracked") return;
      const key = handKey(source);
      present.add(key);
      const fitted = aligned.hands[i];
      if (!fitted || handKey(fitted) !== key) return;
      const raw = offsets(source, fitted);
      if (!raw) return;
      const previous = lookup(source, now);
      const delta = raw.map((p, j) => smoothDelta(p, previous?.delta[j]));
      corrections.set(key, { capturedAtMs, source, delta });
    });
    for (const key of corrections.keys())
      if (!present.has(key)) corrections.delete(key);
  }
  function apply(output: Output, now: number) {
    const hands = output.hands.map((hand) => {
      const saved = lookup(hand, now);
      if (!saved) return hand;
      const joints = hand.joints.map((p, i) =>
        shift(p, saved.delta[i] as Joint),
      );
      return anchor(hand, joints, hand.profile);
    });
    return { ...output, hands };
  }
  function clear() {
    corrections.clear();
  }
  return { update, apply, clear };
}
