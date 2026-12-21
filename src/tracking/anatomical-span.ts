import type { Side } from "../camera/types";
import type { Proportions } from "../hands3d/scan";
import { keyAt } from "../world/keys";
import type { Id } from "./session";

export const defaultProportions: Proportions = {
  widthMm: 68,
  lengthMm: 100,
  fingersMm: [95, 75, 82, 76, 62],
};

export type Placement = Id & { pitch: number };
export type Option = Placement & { score: number };
export type Profiles = (side: Side) => Proportions | undefined;

const FRACTIONS = [0, 0.4, 0.6, 0.8, 1] as const;
const SPAN_FACTOR = 1.3;
const TOLERANCE = 1.1;

export function fullSpanMm(profile: Proportions) {
  return SPAN_FACTOR * (profile.widthMm + profile.lengthMm);
}

export function maxSpanMm(profile: Proportions, a: number, b: number) {
  const low = FRACTIONS[Math.min(a, b) - 1] ?? 0;
  const high = FRACTIONS[Math.max(a, b) - 1] ?? 1;
  return TOLERANCE * fullSpanMm(profile) * (high - low);
}

export function spanMm(a: number, b: number) {
  return Math.abs(keyAt(a).x - keyAt(b).x);
}

export function crosses(a: Placement, b: Placement) {
  if (a.finger === 1 || b.finger === 1) return false;
  const direction = a.side === "R" ? 1 : -1;
  return (
    Math.sign(a.pitch - b.pitch) * Math.sign(a.finger - b.finger) * direction <
    0
  );
}

export function compatible(profile: Proportions, a: Placement, b: Placement) {
  if (a.finger === b.finger || a.pitch === b.pitch) return false;
  if (crosses(a, b)) return false;
  return spanMm(a.pitch, b.pitch) <= maxSpanMm(profile, a.finger, b.finger);
}

export function feasible(
  profiles: Profiles,
  placed: readonly Placement[],
  next: Placement,
) {
  const profile = profiles(next.side) ?? defaultProportions;
  return placed
    .filter((p) => p.side === next.side)
    .every((p) => compatible(profile, p, next));
}

type Search = { picks: (Option | undefined)[]; total: number; count: number };

function better(a: Search, b: Search | undefined) {
  if (!b) return true;
  return a.count !== b.count ? a.count > b.count : a.total > b.total;
}

export function solve(
  notes: readonly (readonly Option[])[],
  fixed: readonly Placement[],
  profiles: Profiles,
) {
  let best: Search | undefined;
  function visit(i: number, placed: Placement[], now: Search) {
    const options = notes[i];
    if (!options) {
      if (better(now, best)) best = now;
      return;
    }
    for (const o of options)
      if (feasible(profiles, placed, o))
        visit(i + 1, [...placed, o], {
          picks: [...now.picks, o],
          total: now.total + o.score,
          count: now.count + 1,
        });
    visit(i + 1, placed, { ...now, picks: [...now.picks, undefined] });
  }
  visit(0, [...fixed], { picks: [], total: 0, count: 0 });
  return best?.picks ?? [];
}
