import type { Camera } from "./camera";
import { blend, poseDelta } from "./solver";

export type Tier = "aruco2" | "aruco1" | "stickers";

const rank: Record<Tier, number> = { stickers: 0, aruco1: 1, aruco2: 2 };
const DEADBAND_MM = 1;
const DEADBAND_DEGREES = 0.2;
const JUMP_MM = 25;
const JUMP_DEGREES = 4;
const ALPHA = 0.25;
const CONFIRMATIONS = 5;
const AGREEMENT_MM = 10;

type Candidate = { tier: Tier; pose: Camera; count: number };

export function tierOf(tags: number): Tier {
  return tags >= 2 ? "aruco2" : "aruco1";
}

export function poseFilter() {
  let current: Camera | undefined;
  let tier: Tier = "stickers";
  let candidate: Candidate | undefined;

  function accept(pose: Camera, next: Tier) {
    current = pose;
    tier = next;
    candidate = undefined;
    return pose;
  }

  function agrees(pose: Camera, next: Tier) {
    return (
      candidate?.tier === next &&
      poseDelta(candidate.pose, pose).mm <= AGREEMENT_MM
    );
  }

  function confirm(pose: Camera, next: Tier, base: Camera) {
    const count = agrees(pose, next) ? (candidate?.count ?? 0) + 1 : 1;
    const anchor = count > 1 && candidate ? candidate.pose : pose;
    candidate = { tier: next, pose: anchor, count };
    return count >= CONFIRMATIONS ? accept(pose, next) : base;
  }

  function glide(base: Camera, pose: Camera, next: Tier) {
    const delta = poseDelta(base, pose);
    if (delta.mm < DEADBAND_MM && delta.degrees < DEADBAND_DEGREES) {
      candidate = undefined;
      return base;
    }
    if (delta.mm > JUMP_MM || delta.degrees > JUMP_DEGREES)
      return confirm(pose, next, base);
    candidate = undefined;
    current = blend(base, delta, ALPHA);
    return current;
  }

  function update(next: Tier, pose: Camera): Camera {
    if (!current || rank[next] > rank[tier]) return accept(pose, next);
    if (tier === "aruco2" && next !== "aruco2") return current;
    return glide(current, pose, next);
  }

  return {
    update,
    tier: () => tier,
    pinned: () => current !== undefined && tier === "aruco2",
    set(pose: Camera) {
      current = pose;
      candidate = undefined;
    },
    reset() {
      current = undefined;
      tier = "stickers";
      candidate = undefined;
    },
  };
}
