import { handKey, type Joint, type Side } from "../camera/types";
import type { Hand, Output, Tip } from "../tracking/session";
import { clampDt, oneEuro, oneEuro3 } from "./one-euro";

export const MAX_SPEED = 14;
export const MIN_STEP = 0.35;
export const RISE_SECONDS = 0.06;
export const COAST_MS = 400;
export const FADE_MS = 350;
export const HAND_LAG_MS = 40;

export const MIN_Z = -0.5;
export const MAX_Z = 3.4;
export const MIN_Y = -0.2;
export const MAX_Y = 2.2;

const PALM = [0, 5, 9, 13, 17];
const QUIET_WIDTH = 0.18;
const SWEEP_SPEED = 45;
const OUTLIER_SPEED = 70;

export type Filtered = {
  output: Output | undefined;
  visibility: Record<Side, number>;
};

export function limit(from: Joint, to: Joint, step: number): Joint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (length <= step) return to;
  const k = step / length;
  return { x: from.x + dx * k, y: from.y + dy * k, z: from.z + dz * k };
}

function between(value: number, low: number, high: number) {
  return Math.min(high, Math.max(low, value));
}

export function bound(point: Joint): Joint {
  return {
    x: point.x,
    y: between(point.y, MIN_Y, MAX_Y),
    z: between(point.z, MIN_Z, MAX_Z),
  };
}

function channel() {
  const filter = oneEuro3({
    minCutoff: 1000 / (2 * Math.PI * HAND_LAG_MS),
    beta: 0.08,
  });
  let last: Joint | undefined;
  return (point: Joint, dt: number, step: number) => {
    last = filter.next(last ? limit(last, point, step) : point, dt);
    return last;
  };
}

function bank() {
  const channels: ReturnType<typeof channel>[] = [];
  return (points: readonly Joint[], dt: number, step: number, origin: number) =>
    points.map((point, i) => {
      const own = (channels[i] ??= channel());
      const local = own({ ...point, x: point.x - origin }, dt, step);
      return { ...local, x: local.x + origin };
    });
}

export function rise(visibility: number, dt: number) {
  return visibility + (1 - visibility) * (1 - Math.exp(-dt / RISE_SECONDS));
}

export function fade(awayMs: number) {
  const t = Math.min(1, Math.max(0, (awayMs - COAST_MS) / FADE_MS));
  return 1 - t * t * (3 - 2 * t);
}

function createTrack() {
  return {
    joints: bank(),
    tips: bank(),
    scale: oneEuro(),
    origin: 0,
    last: undefined as Hand | undefined,
    visibility: 0,
    away: 0,
    seen: Number.NEGATIVE_INFINITY,
  };
}

type Track = ReturnType<typeof createTrack>;

const JOINT_REACH = [8, 4.5, 3, 1.5, 0];

function boundJoint(point: Joint, index: number, joints: Joint[]) {
  const part = index === 0 ? 0 : 1 + ((index - 1) % 4);
  const tip = joints[index === 0 ? 12 : index + 4 - part] ?? point;
  const depth = between(point.z - tip.z, 0, JOINT_REACH[part] as number);
  return { ...bound(point), z: between(point.z, MIN_Z, MAX_Z + depth) };
}

function complete(hand: Hand) {
  return hand.tips.length === 5 && hand.joints.length === 21;
}

function median(values: number[]) {
  return values.sort((a, b) => a - b)[2] as number;
}

function sharedTravel(last: Hand, hand: Hand) {
  const palm = median(
    PALM.map((i) => (hand.joints[i] as Joint).x - (last.joints[i] as Joint).x),
  );
  const tips = median(
    hand.tips.map(
      (tip, i) => tip.measured.x - (last.tips[i] as Tip).measured.x,
    ),
  );
  const direction = Math.sign(palm);
  return direction * Math.max(0, Math.min(Math.abs(palm), direction * tips));
}

function translation(last: Hand | undefined, hand: Hand, dt: number) {
  if (!last || !complete(last) || !complete(hand)) return 0;
  const dx = sharedTravel(last, hand);
  if (Math.abs(dx) > Math.max(2, OUTLIER_SPEED * dt)) return 0;
  const travel = Math.max(0, Math.abs(dx) - QUIET_WIDTH);
  return Math.sign(dx) * Math.min(travel, SWEEP_SPEED * dt);
}

function follow(track: Track, hand: Hand, dt: number, metric: boolean): Hand {
  const bounded = !metric && !hand.cloudAnchored;
  if (!metric && hand.cloudAnchored !== track.last?.cloudAnchored) {
    track.joints = bank();
    track.tips = bank();
  }
  track.origin += translation(track.last, hand, dt);
  const step = Math.max(MIN_STEP, MAX_SPEED * dt);
  const measured = track.tips(
    hand.tips.map((tip) => (bounded ? bound(tip.measured) : tip.measured)),
    dt,
    step,
    track.origin,
  );
  return {
    ...hand,
    scale: track.scale.next(hand.scale, dt),
    joints: track.joints(
      bounded ? hand.joints.map(boundJoint) : hand.joints,
      dt,
      step,
      track.origin,
    ),
    tips: hand.tips.map((tip, i) => ({
      ...tip,
      measured: measured[i] as Joint,
    })),
  };
}

function fresh(track: Track, hand: Hand) {
  return (
    hand.state === "tracked" ||
    (hand.seenMs ?? Number.NEGATIVE_INFINITY) > track.seen
  );
}

function live(track: Track, hand: Hand | undefined): hand is Hand {
  if (!hand || hand.state === "lost" || hand.tips.length === 0) return false;
  return fresh(track, hand);
}

function observe(track: Track, hand: Hand, tick: Tick) {
  track.away = 0;
  track.seen = Math.max(track.seen, hand.seenMs ?? track.seen);
  track.visibility = rise(track.visibility, tick.dt);
  track.last = follow(track, hand, tick.dt, tick.metric);
  return track.last;
}

function coast(
  track: Track,
  elapsedMs: number,
  held: boolean,
): Hand | undefined {
  if (!track.last) return undefined;
  if (!held) track.away += elapsedMs;
  track.visibility = Math.min(track.visibility, fade(track.away));
  if (track.visibility > 0) return { ...track.last, state: "stale" };
  Object.assign(track, createTrack());
  return undefined;
}

type Tick = { dt: number; ms: number; held: boolean; metric: boolean };

function step(track: Track, hand: Hand | undefined, tick: Tick) {
  return live(track, hand)
    ? observe(track, hand, tick)
    : coast(track, tick.ms, tick.held);
}

function holding(output: Output, side: Side) {
  return output.held.some((d) => d.chosen?.side === side);
}

export function handFilter(clearMissing = false, liveMetric = false) {
  const tracks = new Map<string, Track>();
  let clock = Number.NaN;
  function reset() {
    tracks.clear();
  }
  function update(output: Output | undefined, nowMs: number): Filtered {
    const elapsed = Math.max(0, nowMs - clock);
    const dt = clampDt(elapsed / 1000);
    clock = nowMs;
    if (!output) {
      reset();
      return { output, visibility: { L: 0, R: 0 } };
    }
    const current = new Map(output.hands.map((h) => [handKey(h), h]));
    const visibility = { L: 0, R: 0 };
    const hands: Hand[] = [];
    for (const key of new Set([...tracks.keys(), ...current.keys()])) {
      const track = tracks.get(key) ?? createTrack();
      const hand = advance(track, current.get(key), output, dt, elapsed);
      if (!hand) {
        tracks.delete(key);
        continue;
      }
      tracks.set(key, track);
      hands.push(hand);
      visibility[hand.side] = Math.max(visibility[hand.side], track.visibility);
    }
    return { output: { ...output, hands }, visibility };
  }
  function advance(
    track: Track,
    current: Hand | undefined,
    output: Output,
    dt: number,
    ms: number,
  ) {
    if (!current && clearMissing) return;
    const side = current?.side ?? track.last?.side;
    if (side)
      return step(track, current, {
        dt,
        ms,
        held: holding(output, side),
        metric: liveMetric && !!output.registered,
      });
  }
  return { update, reset };
}
