import { Vector3 } from "three";
import type { Joint } from "../camera/types";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand } from "../tracking/session";
import { pitchMm } from "../world/keys";
import type { HandPatch } from "../world/refinement";

function surfaceOffsets(patch: HandPatch) {
  const offsets = patch.joints.map(() => new Vector3());
  const distances = patch.joints.map(() => 30 ** 2);
  const delta = new Vector3();
  patch.indices.forEach((index, i) => {
    delta.fromArray(patch.positionsMm, i * 3).sub(patch.joints[index] as Joint);
    const distance = delta.lengthSq();
    if (distance >= Number(distances[index])) return;
    distances[index] = distance;
    offsets[index]?.copy(delta).clampLength(0, 20).divideScalar(pitchMm);
  });
  return offsets;
}

export function surfaceGrip() {
  let previous: HandPatch | undefined;
  let target: Vector3[] = [];
  const applied = Array.from({ length: 21 }, () => new Vector3());
  return (hand: Hand, patch?: HandPatch): Hand => {
    if (patch && patch !== previous) {
      target = surfaceOffsets(patch);
      previous = patch;
    }
    const joints = hand.joints.map((joint, i) => {
      const delta = target[i];
      if (!delta) return joint;
      const offset = (applied[i] as Vector3).lerp(delta, 0.5);
      return new Vector3().copy(joint).add(offset);
    });
    const tips = hand.tips.map((tip) => ({
      ...tip,
      measured: joints[4 * tip.finger] as Joint,
    }));
    return {
      ...hand,
      profile: hand.profile ?? defaultProportions,
      joints,
      tips,
    };
  };
}
