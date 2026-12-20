import type { Joint } from "../camera/types";
import type { Proportions } from "../hands3d/scan";

export const MAX_CORRECTION_MM = 40;
export const MAX_HEIGHT_MM = 130;
const FINGERS = [0, 1, 2, 3, 4] as const;

const clamp = (low: number, high: number, value: number) =>
  Math.max(low, Math.min(high, value));

export function elevationMm(lengthMm: number, planeMm: number) {
  return Math.sqrt(Math.max(0, lengthMm ** 2 - planeMm ** 2));
}

function steps(plane: readonly Joint[], base: number) {
  return [0, 1, 2].map((i) => {
    const a = plane[base + i];
    const b = plane[base + i + 1];
    return a && b ? Math.hypot(a.x - b.x, a.z - b.z) : 0;
  });
}

function fractions(lengths: readonly number[]) {
  const total = lengths.reduce((sum, v) => sum + v, 0);
  const cumulative = [0];
  for (const v of lengths) cumulative.push((cumulative.at(-1) ?? 0) + v);
  return {
    total,
    share: cumulative.map((v, i) => (total > 0 ? v / total : i / 3)),
  };
}

export function chainHeights(
  plane: readonly Joint[],
  heights: readonly number[],
  finger: number,
  lengthMm: number,
) {
  const base = 4 * finger + 1;
  const { total, share } = fractions(steps(plane, base));
  const root = heights[base] ?? 0;
  const tip = heights[base + 3] ?? 0;
  const direction = Math.sign(tip - root) || -1;
  const goal = clamp(
    0,
    MAX_HEIGHT_MM,
    root + direction * elevationMm(lengthMm, total),
  );
  const delta = clamp(-MAX_CORRECTION_MM, MAX_CORRECTION_MM, goal - tip);
  return share.map((f, i) =>
    clamp(0, MAX_HEIGHT_MM, (heights[base + i] ?? 0) + delta * f),
  );
}

export function foreshorten(
  plane: readonly Joint[],
  heights: readonly number[],
  profile: Proportions,
) {
  if (plane.length !== 21 || heights.length !== 21) return [...heights];
  const next = [...heights];
  for (const f of FINGERS) {
    const chain = chainHeights(plane, heights, f, profile.fingersMm[f]);
    chain.forEach((v, i) => {
      next[4 * f + 1 + i] = v;
    });
  }
  return next;
}
