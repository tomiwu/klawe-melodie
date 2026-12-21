import { handKey, type HandFrame, type Joint } from "../camera/types";
import { proportions, type handScan, type Proportions } from "../hands3d/scan";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand, Output } from "../tracking/session";
import type { Camera } from "./camera";
import { depthBias } from "./depth-bias";
import { depthFit } from "./hand-cloud-fit";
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
  const fit = depthFit(withProfile(hand, known), camera, cloud, reference);
  const sample = known ?? initialSize(sizes, key, fit?.joints ?? hand.joints);
  if (!fit) return withProfile(hand, sample);
  return { ...anchor(hand, fit.joints, sample), depthWrist: fit.depthWrist };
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

export const depthTimeoutMs = 2200;

export function liveDepth(atMs: number, now: number) {
  const age = now - atMs;
  return age >= 0 && age <= depthTimeoutMs;
}

type Correction = {
  capturedAtMs: number;
  readyAtMs: number;
  source: Hand;
  bias: ReturnType<typeof depthBias>;
};

function difference(a: Joint, b: Joint) {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function lengthMm(p: Joint) {
  return pitchMm * Math.hypot(p.x, p.y, p.z);
}

function compatible(hand: Hand, source: Hand) {
  if (source.side !== hand.side || hand.state !== "tracked") return false;
  if (hand.joints.length !== 21) return false;
  return hand.joints.every(
    (p, i) => lengthMm(difference(p, source.joints[i] as Joint)) <= 300,
  );
}

function measuredWrist(hand: Hand) {
  if (!hand.cloudAnchored || hand.joints.length !== 21) return;
  return hand.depthWrist ?? hand.joints[0];
}

function wristResidual(source: Hand, fitted: Hand) {
  const wrist = measuredWrist(fitted);
  if (!wrist || source.joints.length !== 21) return;
  const delta = difference(wrist, source.joints[0] as Joint);
  if (lengthMm(delta) <= 250) return delta;
}

export function depthAnchors() {
  const corrections = new Map<string, Correction>();
  function lookup(hand: Hand, now: number) {
    const saved = corrections.get(handKey(hand));
    if (!saved || !liveDepth(saved.readyAtMs, now)) return;
    if (compatible(hand, saved.source)) return saved;
  }
  function retarget(
    source: Hand,
    fitted: Hand,
    capturedAtMs: number,
    now: number,
  ) {
    const target = wristResidual(source, fitted);
    if (!target) return;
    const key = handKey(source);
    const previous = corrections.get(key);
    if (previous && capturedAtMs <= previous.capturedAtMs) return;
    const bias = lookup(source, now)?.bias ?? depthBias(now);
    bias.set(target, now);
    corrections.set(key, {
      capturedAtMs,
      readyAtMs: now,
      source,
      bias,
    });
  }
  function update(
    pose: Output,
    aligned: Output,
    capturedAtMs: number,
    now: number,
  ) {
    if (!liveDepth(capturedAtMs, now)) return;
    pose.hands.forEach((source, i) => {
      if (source.state !== "tracked") return;
      const fitted = aligned.hands[i];
      if (fitted && handKey(fitted) === handKey(source))
        retarget(source, fitted, capturedAtMs, now);
    });
    for (const [key, saved] of corrections)
      if (now - saved.readyAtMs > depthTimeoutMs) corrections.delete(key);
  }
  function apply(output: Output, now: number) {
    const hands = output.hands.map((hand) => {
      const saved = lookup(hand, now);
      if (!saved) return hand;
      const joints = saved.bias.translate(hand.joints, now);
      return anchor(hand, joints, hand.profile);
    });
    return { ...output, hands };
  }
  function clear() {
    corrections.clear();
  }
  return { update, apply, clear };
}
