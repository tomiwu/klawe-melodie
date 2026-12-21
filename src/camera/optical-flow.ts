import type { Pixels } from "./pixels";
import { channel, clamp } from "./pixels";
import type { Point, Side, TrackedHand } from "./types";

const WINDOW = 3;
const ITERATIONS = 3;
const MIN_DET = 1e-3;
const MAX_SHIFT = 24;
const MIN_VALID = 0.7;
export const MAX_BRIDGE = 2;

export interface Gray {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}
export type Pyramid = readonly [Gray, Gray];
type Move = readonly (Point | undefined)[];
type Normal = { gxx: number; gxy: number; gyy: number; bx: number; by: number };

export function toGray(pixels: Pixels): Gray {
  const data = Float32Array.from(
    { length: pixels.width * pixels.height },
    (_, i) =>
      0.299 * channel(pixels, i, 0) +
      0.587 * channel(pixels, i, 1) +
      0.114 * channel(pixels, i, 2),
  );
  return { width: pixels.width, height: pixels.height, data };
}

function cell(gray: Gray, x: number, y: number) {
  const cx = clamp(x, 0, gray.width - 1);
  const cy = clamp(y, 0, gray.height - 1);
  return gray.data[cy * gray.width + cx] ?? 0;
}

export function halve(gray: Gray): Gray {
  const width = Math.max(1, gray.width >> 1);
  const height = Math.max(1, gray.height >> 1);
  const data = Float32Array.from({ length: width * height }, (_, i) => {
    const x = (i % width) * 2;
    const y = Math.floor(i / width) * 2;
    return (
      (cell(gray, x, y) +
        cell(gray, x + 1, y) +
        cell(gray, x, y + 1) +
        cell(gray, x + 1, y + 1)) /
      4
    );
  });
  return { width, height, data };
}

export function pyramid(gray: Gray): Pyramid {
  return [gray, halve(gray)];
}

export function sample(gray: Gray, x: number, y: number) {
  const fx = Math.floor(x);
  const fy = Math.floor(y);
  const tx = x - fx;
  const ty = y - fy;
  const top = cell(gray, fx, fy) * (1 - tx) + cell(gray, fx + 1, fy) * tx;
  const bottom =
    cell(gray, fx, fy + 1) * (1 - tx) + cell(gray, fx + 1, fy + 1) * tx;
  return top * (1 - ty) + bottom * ty;
}

function accumulate(
  normal: Normal,
  before: Gray,
  after: Gray,
  at: Point,
  shift: Point,
) {
  const ix =
    (sample(before, at.x + 1, at.y) - sample(before, at.x - 1, at.y)) / 2;
  const iy =
    (sample(before, at.x, at.y + 1) - sample(before, at.x, at.y - 1)) / 2;
  const it =
    sample(after, at.x + shift.x, at.y + shift.y) - sample(before, at.x, at.y);
  normal.gxx += ix * ix;
  normal.gxy += ix * iy;
  normal.gyy += iy * iy;
  normal.bx += ix * it;
  normal.by += iy * it;
}

function normalAt(before: Gray, after: Gray, at: Point, shift: Point) {
  const normal: Normal = { gxx: 0, gxy: 0, gyy: 0, bx: 0, by: 0 };
  for (let j = -WINDOW; j <= WINDOW; j++)
    for (let i = -WINDOW; i <= WINDOW; i++)
      accumulate(normal, before, after, { x: at.x + i, y: at.y + j }, shift);
  return normal;
}

function solve(n: Normal): Point | undefined {
  const det = n.gxx * n.gyy - n.gxy * n.gxy;
  if (det < MIN_DET) return undefined;
  return {
    x: (n.gxy * n.by - n.gyy * n.bx) / det,
    y: (n.gxy * n.bx - n.gxx * n.by) / det,
  };
}

export function refine(
  before: Gray,
  after: Gray,
  at: Point,
  start: Point,
): Point | undefined {
  let shift = start;
  for (let k = 0; k < ITERATIONS; k++) {
    const step = solve(normalAt(before, after, at, shift));
    if (!step) return undefined;
    shift = { x: shift.x + step.x, y: shift.y + step.y };
  }
  return shift;
}

function track(before: Pyramid, after: Pyramid, at: Point) {
  const coarse = refine(
    before[1],
    after[1],
    { x: at.x / 2, y: at.y / 2 },
    { x: 0, y: 0 },
  );
  if (!coarse) return undefined;
  const fine = refine(before[0], after[0], at, {
    x: coarse.x * 2,
    y: coarse.y * 2,
  });
  const far = fine && Math.hypot(fine.x, fine.y) > MAX_SHIFT;
  return far ? undefined : fine;
}

export function trackPoints(
  before: Pyramid,
  after: Pyramid,
  points: readonly Point[],
): Move {
  const { width, height } = before[0];
  return points.map((p) => {
    const found = track(before, after, { x: p.x * width, y: p.y * height });
    return found && { x: found.x / width, y: found.y / height };
  });
}

function validShare(move: Move) {
  return move.filter(Boolean).length / Math.max(1, move.length);
}

function meanOf(move: Move): Point {
  const valid = move.filter((m): m is Point => m !== undefined);
  const n = Math.max(1, valid.length);
  return {
    x: valid.reduce((s, m) => s + m.x, 0) / n,
    y: valid.reduce((s, m) => s + m.y, 0) / n,
  };
}

function moved(p: Point, m: Point): Point {
  return { x: p.x + m.x, y: p.y + m.y };
}

export function shifted(
  hand: TrackedHand,
  move: Move,
): TrackedHand | undefined {
  const image = hand.image;
  if (!image || move.length !== image.length || validShare(move) < MIN_VALID)
    return undefined;
  const mean = meanOf(move);
  const step = (i: number) => move[i] ?? mean;
  const joints = image.map((p, i) => ({ ...moved(p, step(i)), z: p.z }));
  const tips = hand.tips.map((p, i) => moved(p, step(4 * (i + 1))));
  return { ...hand, image: joints, tips };
}

function withVelocity(hand: TrackedHand, move: Move | undefined) {
  if (!move) return hand;
  const mean = meanOf(move);
  const velocity = move.map((m) => m ?? mean);
  return { ...hand, cue: { ...hand.cue, velocity } };
}

type Memory = Map<Side, { hand: TrackedHand; missed: number }>;

function moves(before: Pyramid | undefined, after: Pyramid, memory: Memory) {
  const result = new Map<Side, Move>();
  if (!before) return result;
  for (const [side, { hand }] of memory)
    result.set(side, trackPoints(before, after, hand.image ?? []));
  return result;
}

function follow(
  entry: { hand: TrackedHand; missed: number },
  move: Move | undefined,
  limit: number,
) {
  if (!move || entry.missed >= limit) return undefined;
  return shifted(entry.hand, move);
}

function bridge(
  memory: Memory,
  seen: ReadonlySet<Side>,
  shifts: ReadonlyMap<Side, Move>,
  limit: number,
) {
  const bridged: TrackedHand[] = [];
  for (const [side, entry] of [...memory]) {
    if (seen.has(side)) continue;
    const hand = follow(entry, shifts.get(side), limit);
    if (!hand) memory.delete(side);
    else memory.set(side, { hand, missed: entry.missed + 1 });
    if (hand) bridged.push(hand);
  }
  return bridged;
}

export function flowTracker(limit = MAX_BRIDGE) {
  let before: Pyramid | undefined;
  const memory: Memory = new Map();
  return {
    update(pixels: Pixels, hands: readonly TrackedHand[]): TrackedHand[] {
      const after = pyramid(toGray(pixels));
      const shifts = moves(before, after, memory);
      before = after;
      const seen = new Set(hands.map((h) => h.side));
      const bridged = bridge(memory, seen, shifts, limit);
      const current = hands.map((hand) => {
        memory.set(hand.side, { hand, missed: 0 });
        return withVelocity(hand, shifts.get(hand.side));
      });
      return [...current, ...bridged];
    },
    reset() {
      before = undefined;
      memory.clear();
    },
  };
}
