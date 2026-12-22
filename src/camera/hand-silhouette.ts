import type { Mask, Pixels } from "./pixels";
import { channel, luma, sameSize, within } from "./pixels";
import type { Point, TrackedHand } from "./types";

const THRESHOLD = 48;
const CHROMA_WEIGHT = 0.8;
const MIN_SUPPORT = 0.2;
const MAX_FOREGROUND = 0.6;

function chroma(pixels: Pixels, index: number) {
  const green = channel(pixels, index, 1);
  return [channel(pixels, index, 0) - green, channel(pixels, index, 2) - green];
}

function difference(current: Pixels, reference: Pixels, index: number) {
  const [rc = 0, bc = 0] = chroma(current, index);
  const [rr = 0, br = 0] = chroma(reference, index);
  const shift = Math.abs(rc - rr) + Math.abs(bc - br);
  return (
    Math.abs(luma(current, index) - luma(reference, index)) +
    CHROMA_WEIGHT * shift
  );
}

export function rawMask(current: Pixels, reference: Pixels): Mask | undefined {
  if (!sameSize(current, reference)) return undefined;
  const { width, height } = current;
  const data = Uint8Array.from({ length: width * height }, (_, i) =>
    difference(current, reference, i) > THRESHOLD ? 1 : 0,
  );
  return { width, height, data };
}

export function valueAt(mask: Mask, x: number, y: number) {
  return within(mask, x, y) ? (mask.data[y * mask.width + x] ?? 0) : 0;
}

function pass(mask: Mask, dx: number, dy: number, solid: boolean): Mask {
  const { width, height } = mask;
  const data = Uint8Array.from(mask.data, (centre, i) => {
    const x = i % width;
    const y = (i - x) / width;
    const before = valueAt(mask, x - dx, y - dy);
    const after = valueAt(mask, x + dx, y + dy);
    return solid ? before & centre & after : before | centre | after;
  });
  return { width, height, data };
}

function morph(mask: Mask, solid: boolean) {
  return pass(pass(mask, 1, 0, solid), 0, 1, solid);
}

export function clean(mask: Mask) {
  const opened = morph(morph(mask, true), false);
  return morph(morph(opened, false), true);
}

export function silhouette(
  current: Pixels,
  reference: Pixels,
): Mask | undefined {
  const mask = rawMask(current, reference);
  return mask && clean(mask);
}

export function foregroundRatio(mask: Mask) {
  const total = mask.data.reduce((sum, v) => sum + v, 0);
  return total / Math.max(1, mask.data.length);
}

export function usable(mask: Mask | undefined): mask is Mask {
  return mask !== undefined && foregroundRatio(mask) < MAX_FOREGROUND;
}

function covered(mask: Mask, point: Point) {
  const x = Math.floor(point.x * mask.width);
  const y = Math.floor(point.y * mask.height);
  return valueAt(mask, x, y) === 1;
}

export function coverage(mask: Mask, points: readonly Point[]) {
  if (!points.length) return 0;
  return points.filter((p) => covered(mask, p)).length / points.length;
}

export function supported(mask: Mask, hand: TrackedHand, min = MIN_SUPPORT) {
  return coverage(mask, hand.image ?? hand.tips) >= min;
}
