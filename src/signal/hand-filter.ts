import type { Joint, Side } from "../camera/types";
import type { Hand, Output } from "../tracking/session";
import { clampDt, oneEuro, oneEuro3 } from "./one-euro";

export const MAX_SPEED = 14;
export const MIN_STEP = 0.35;
export const RISE_SECONDS = 0.06;
export const COAST_MS = 250;
export const FADE_MS = 250;

const SIDES: Side[] = ["L", "R"];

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

function channel() {
  const filter = oneEuro3();
  let last: Joint | undefined;
  return (point: Joint, dt: number, step: number) => {
    last = filter.next(last ? limit(last, point, step) : point, dt);
    return last;
  };
}

function bank() {
  const channels: ReturnType<typeof channel>[] = [];
  return (points: readonly Joint[], dt: number, step: number) =>
    points.map((point, i) => {
      const own = (channels[i] ??= channel());
      return own(point, dt, step);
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
    last: undefined as Hand | undefined,
    visibility: 0,
    away: 0,
  };
}

type Track = ReturnType<typeof createTrack>;

function follow(track: Track, hand: Hand, dt: number): Hand {
  const step = Math.max(MIN_STEP, MAX_SPEED * dt);
  const measured = track.tips(
    hand.tips.map((tip) => tip.measured),
    dt,
    step,
  );
  return {
    ...hand,
    scale: track.scale.next(hand.scale, dt),
    joints: track.joints(hand.joints, dt, step),
    tips: hand.tips.map((tip, i) => ({
      ...tip,
      measured: measured[i] as Joint,
    })),
  };
}

function live(hand: Hand | undefined): hand is Hand {
  return hand?.state === "tracked" && hand.tips.length > 0;
}

function observe(track: Track, hand: Hand, dt: number) {
  track.away = 0;
  track.visibility = rise(track.visibility, dt);
  track.last = follow(track, hand, dt);
  return track.last;
}

function coast(track: Track, elapsedMs: number): Hand | undefined {
  if (!track.last) return undefined;
  track.away += elapsedMs;
  track.visibility = Math.min(track.visibility, fade(track.away));
  if (track.visibility > 0) return { ...track.last, state: "stale" };
  Object.assign(track, createTrack());
  return undefined;
}

function step(track: Track, hand: Hand | undefined, dt: number, ms: number) {
  return live(hand) ? observe(track, hand, dt) : coast(track, ms);
}

export function handFilter() {
  let tracks = { L: createTrack(), R: createTrack() };
  let clock = Number.NaN;
  function reset() {
    tracks = { L: createTrack(), R: createTrack() };
  }
  function update(output: Output | undefined, nowMs: number): Filtered {
    const elapsed = Math.max(0, nowMs - clock);
    const dt = clampDt(elapsed / 1000);
    clock = nowMs;
    if (!output) {
      reset();
      return { output, visibility: { L: 0, R: 0 } };
    }
    const hands = SIDES.flatMap((side) => {
      const hand = step(
        tracks[side],
        output.hands.find((h) => h.side === side),
        dt,
        elapsed,
      );
      return hand ? [hand] : [];
    });
    return {
      output: { ...output, hands },
      visibility: { L: tracks.L.visibility, R: tracks.R.visibility },
    };
  }
  return { update, reset };
}
