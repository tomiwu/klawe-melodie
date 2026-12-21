import { handKey, type Joint } from "../camera/types";
import type { Hand } from "../tracking/session";
import { board, toWorld } from "./keys";

const keys = board().flatMap((key) => key.top);
const left = Math.min(...keys.map((p) => p.x)) - 50;
const right = Math.max(...keys.map((p) => p.x)) + 50;
const back = Math.min(...keys.map((p) => p.z));
const front = Math.max(...keys.map((p) => p.z)) + 180;
const replayWindow = { holdMs: 350, fadeMs: 350 };
export const liveWindow = { holdMs: 70, fadeMs: 110 };

function inside(v: number, low: number, high: number, margin: number) {
  return v >= low - margin && v <= high + margin;
}

export function overKeys({ x, y, z }: Joint, visible: boolean) {
  const margin = visible ? 40 : 0;
  return (
    inside(x, left, right, margin) &&
    inside(y, 0, 240, margin) &&
    inside(z, back, front, margin)
  );
}

function palm(hand: Hand) {
  const points = [0, 5, 9, 13, 17].map((i) => toWorld(hand.joints[i] as Joint));
  const center = (axis: keyof Joint) =>
    points.reduce((sum, p) => sum + p[axis], 0) / points.length;
  return { x: center("x"), y: center("y"), z: center("z") };
}

export type ZoneState = Map<string, { hand: Hand; atMs: number }>;

export function zoneOpacity(
  zone: ZoneState,
  hand: Hand,
  now: number,
  { holdMs, fadeMs } = replayWindow,
) {
  const last = zone.get(handKey(hand));
  if (!last) return 0;
  const t = Math.min(1, Math.max(0, (now - last.atMs - holdMs) / fadeMs));
  return 1 - t * t * (3 - 2 * t);
}

function recent(previous: ZoneState, now: number, duration: number) {
  const next: ZoneState = new Map();
  for (const [key, { hand, atMs }] of previous) {
    if (now >= atMs && now - atMs < duration)
      next.set(key, { hand: { ...hand, state: "stale" }, atMs });
  }
  return next;
}

function tracked(hand: Hand) {
  return hand.state === "tracked" && hand.joints.length === 21;
}

export function playingZone(
  previous: ZoneState,
  hands: readonly Hand[],
  now: number,
  coast = false,
  { holdMs, fadeMs } = replayWindow,
) {
  const next = recent(previous, now, holdMs + fadeMs);
  for (const hand of hands) {
    if (!tracked(hand)) continue;
    const key = handKey(hand);
    if (overKeys(palm(hand), next.has(key))) next.set(key, { hand, atMs: now });
    else if (!coast) next.delete(key);
  }
  return next;
}
