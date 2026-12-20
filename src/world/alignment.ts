import type { HandFrame, Joint } from "../camera/types";
import { liveSize, proportions } from "../hands3d/scan";
import type { Hand, Output } from "../tracking/session";
import type { Camera } from "./camera";
import { fitCloud } from "./hand-cloud-fit";
import { pitchMm } from "./keys";
import type { PointCloud } from "./point-cloud";

export function handSizes() {
  return { L: liveSize(), R: liveSize() };
}

function raySize(hand: Hand, size: ReturnType<typeof liveSize>) {
  if (hand.profile) return hand;
  const profile = size(
    proportions(hand.joints, pitchMm),
    hand.seenMs ?? hand,
    false,
  );
  return profile ? { ...hand, profile } : hand;
}

function align(
  hand: Hand,
  camera: Camera,
  size: ReturnType<typeof liveSize>,
  cloud?: PointCloud,
  reference?: HandFrame,
): Hand {
  const joints = fitCloud(hand, camera, cloud, reference);
  if (!joints || !cloud) return raySize(hand, size);
  const sample = proportions(joints, pitchMm);
  if (!sample) return raySize(hand, size);
  const profile = hand.profile ?? size(sample, cloud, true);
  const tips = hand.tips.map((t) => ({
    ...t,
    measured: joints[4 * t.finger] as Joint,
  }));
  return { ...hand, profile, joints, tips, cloudAnchored: true };
}

export function alignDepth(
  output: Output | undefined,
  cloud: PointCloud | undefined,
  reference?: HandFrame,
  sizes = handSizes(),
) {
  const camera = output?.camera;
  if (!camera || !output.registered) return output;
  const hands = output.hands.map((hand) =>
    hand.state === "tracked"
      ? align(hand, camera, sizes[hand.side], cloud, reference)
      : hand,
  );
  if (hands.every((h, i) => h === output.hands[i])) return output;
  return {
    ...output,
    hands,
  };
}
