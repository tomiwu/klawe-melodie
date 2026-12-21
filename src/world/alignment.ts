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
