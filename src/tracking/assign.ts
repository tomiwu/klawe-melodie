import type { Joint } from "../camera/types";
import { keyAt, keyContact, pitchMm } from "../world/keys";
import {
  solve,
  type Option,
  type Placement,
  type Profiles,
} from "./anatomical-span";
import { distance } from "./plane";
import { priorBonus, type ScorePrior } from "./score-prior";
import type { Decision, Id, Tip } from "./session";

export const proposed = {
  gapMs: 100,
  matchMs: 250,
  hideMs: 500,
  margin: 0.06,
  reach: 0.65,
  checkW: 0.3,
};

export const TOP_CANDIDATES = 3;
export const MAX_GROUP = 4;

export type Scoring = { strike: number; prior?: ScorePrior };
export type Candidate = {
  side: Id["side"];
  finger: Id["finger"];
  score: number;
  base: number;
  distanceW: number;
  contact: Joint;
};

export const same = (a: Id | null, b: Id) =>
  a?.side === b.side && a.finger === b.finger;

const clampDown = (v: number) => Math.max(-1, Math.min(1, v));

export function candidate(
  tip: Tip,
  pitch: number,
  previous: Tip[],
  scoring: Scoring,
): Candidate {
  const { side, finger, measured: p } = tip;
  const contact = keyContact(pitch, p);
  const distanceW = distance(p, contact);
  const down = (previous.find((t) => same(t, tip))?.measured.y ?? p.y) - p.y;
  const dx = Math.abs(p.x - (4 + keyAt(pitch).x / pitchMm));
  const base =
    1 -
    distanceW -
    0.3 * dx -
    0.2 * p.y +
    0.15 * clampDown(down) +
    scoring.strike * Math.max(0, clampDown(down));
  const bonus = priorBonus(
    scoring.prior,
    pitch,
    tip,
    distanceW,
    proposed.reach,
  );
  return { side, finger, score: base + bonus, base, distanceW, contact };
}

export function reject(best: Candidate | undefined, margin: number | null) {
  if (!best) return "busy";
  if (best.distanceW > proposed.reach) return "range";
  if (margin !== null && margin < proposed.margin) return "ambiguous";
  return "matched";
}

export function scoreMargin([best, next]: Candidate[]) {
  return best && next ? best.base - next.base : null;
}

export function rank(
  pitch: number,
  tips: Tip[],
  previous: Tip[],
  scoring: Scoring,
) {
  return tips
    .map((t) => candidate(t, pitch, previous, scoring))
    .sort((a, b) => b.score - a.score);
}

export function decide(
  decision: Decision,
  ranked: Candidate[],
  margin: number | null,
  reason: string,
  pick?: Candidate,
): Decision {
  return {
    ...decision,
    ranked: ranked.map(({ side, finger, distanceW, score }) => ({
      side,
      finger,
      distanceW,
      score,
    })),
    margin,
    reason,
    chosen: pick ? { side: pick.side, finger: pick.finger } : null,
    contact: pick?.contact ?? null,
  };
}

export function assign(
  decision: Decision,
  tips: Tip[],
  held: Decision[],
  previous: Tip[],
  scoring: Scoring,
): Decision {
  const free = tips.filter((t) => !held.some((d) => same(d.chosen, t)));
  const ranked = rank(decision.pitch, free, previous, scoring);
  const [best] = ranked;
  const margin = scoreMargin(ranked);
  const reason = reject(best, margin);
  return decide(
    decision,
    ranked,
    margin,
    reason,
    reason === "matched" ? best : undefined,
  );
}

function options(ranked: Candidate[], pitch: number): Option[] {
  return ranked
    .filter((c) => c.distanceW <= proposed.reach)
    .slice(0, TOP_CANDIDATES)
    .map((c) => ({ side: c.side, finger: c.finger, pitch, score: c.score }));
}

function pruned(decision: Decision, ranked: Candidate[]) {
  const [best] = ranked;
  const margin = scoreMargin(ranked);
  const near = best !== undefined && best.distanceW <= proposed.reach;
  const reason = near ? "anatomy" : reject(best, margin);
  return decide(decision, ranked, margin, reason);
}

function resolve(
  decision: Decision,
  ranked: Candidate[],
  pick: Option | undefined,
): Decision {
  const chosen = ranked.find((c) => same(pick ?? null, c));
  if (!chosen) return pruned(decision, ranked);
  const margin = scoreMargin(ranked);
  const reason = chosen === ranked[0] ? reject(chosen, margin) : "matched";
  const match = reason === "matched" ? chosen : undefined;
  return decide(decision, ranked, margin, reason, match);
}

export function assignGroup(
  group: Decision[],
  tips: Tip[],
  fixed: Decision[],
  previous: Tip[],
  scoring: (pitch: number) => Scoring,
  profiles: Profiles,
): Decision[] {
  const free = tips.filter((t) => !fixed.some((d) => same(d.chosen, t)));
  const ranks = group.map((d) =>
    rank(d.pitch, free, previous, scoring(d.pitch)),
  );
  const placed: Placement[] = fixed.flatMap((d) =>
    d.chosen ? [{ ...d.chosen, pitch: d.pitch }] : [],
  );
  const picks = solve(
    group.map((d, i) => options(ranks[i] ?? [], d.pitch)),
    placed,
    profiles,
  );
  return group.map((d, i) => resolve(d, ranks[i] ?? [], picks[i]));
}
