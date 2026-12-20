import { expect, it } from "vitest";
import { keyAt, pitchMm } from "../world/keys";
import { defaultProportions } from "./anatomical-span";
import { assign, assignGroup, candidate, type Scoring } from "./assign";
import { PRIOR_BONUS, type ScorePrior } from "./score-prior";
import type { Decision, Id, Tip } from "./session";

const keyX = (pitch: number) => 4 + keyAt(pitch).x / pitchMm;
const tip = (finger: Id["finger"], x: number, side: Id["side"] = "R"): Tip => ({
  side,
  finger,
  measured: { x, y: 0.3, z: 0.4 },
  under: null,
});
const open = (pitch: number): Decision => ({
  pitch,
  onSeq: 1,
  frameMs: 0,
  ranked: [],
  chosen: null,
  reason: "missing",
  margin: null,
  contact: null,
});
const plain: Scoring = { strike: 0 };
const withPrior = (prior: ScorePrior): Scoring => ({ strike: 0, prior });
const profiles = () => defaultProportions;

it("scores by distance and keeps the base score without a bonus", () => {
  const near = candidate(tip(2, keyX(60)), 60, [], plain);
  const far = candidate(tip(3, keyX(60) + 0.4), 60, [], plain);
  expect(near.score).toBe(near.base);
  expect(near.score).toBeGreaterThan(far.score);
});

it("adds the strike bonus only for a descending finger", () => {
  const before = [tip(2, keyX(60))];
  const lower = {
    ...tip(2, keyX(60)),
    measured: { x: keyX(60), y: 0.1, z: 0.4 },
  };
  const strike: Scoring = { strike: 0.1 };
  const down = candidate(lower, 60, before, strike);
  const none = candidate(lower, 60, before, plain);
  expect(down.score - none.score).toBeCloseTo(0.1 * 0.2, 5);
  const rising = candidate(before[0] as Tip, 60, [lower], strike);
  expect(rising.score).toBe(
    candidate(before[0] as Tip, 60, [lower], plain).score,
  );
});

it("matches the nearest free finger and skips held fingers", () => {
  const tips = [tip(2, keyX(60)), tip(3, keyX(60) + 0.5)];
  expect(assign(open(60), tips, [], [], plain).chosen?.finger).toBe(2);
  const held = { ...open(62), chosen: { side: "R", finger: 2 } } as Decision;
  expect(assign(open(60), tips, [held], [], plain).chosen?.finger).toBe(3);
});

it("reports busy, range and ambiguous without choosing a finger", () => {
  const busy = assign(open(60), [], [], [], plain);
  expect(busy).toMatchObject({ reason: "busy", chosen: null, contact: null });
  const far = assign(open(60), [tip(2, keyX(60) + 3)], [], [], plain);
  expect(far).toMatchObject({ reason: "range", chosen: null, contact: null });
  const twins = [tip(2, keyX(60) + 0.02), tip(3, keyX(60) + 0.03)];
  expect(assign(open(60), twins, [], [], plain)).toMatchObject({
    reason: "ambiguous",
    chosen: null,
  });
});

it("lets the score prior break a tie in order only and never in outcome", () => {
  const twins = [tip(2, keyX(60) + 0.02), tip(3, keyX(60) + 0.03)];
  const off = assign(open(60), twins, [], [], plain);
  const on = assign(
    open(60),
    twins,
    [],
    [],
    withPrior([{ pitch: 60, side: "R", finger: 3 }]),
  );
  expect(off.ranked[0]?.finger).toBe(2);
  expect(on.ranked[0]?.finger).toBe(3);
  expect(on.reason).toBe("ambiguous");
  expect(on.chosen).toBeNull();
  expect(on.contact).toBeNull();
});

it("never lets the prior change a clear match or add more than its bound", () => {
  const tips = [tip(2, keyX(60)), tip(3, keyX(60) + 0.5)];
  const off = assign(open(60), tips, [], [], plain);
  const on = assign(
    open(60),
    tips,
    [],
    [],
    withPrior([{ pitch: 60, side: "R", finger: 3 }]),
  );
  expect(on.chosen).toEqual(off.chosen);
  const gain = (on.ranked[1]?.score ?? 0) - (off.ranked[1]?.score ?? 0);
  expect(gain).toBeLessThanOrEqual(PRIOR_BONUS + 1e-9);
});

it("never matches an out of reach finger even when the prior expects it", () => {
  const prior = withPrior([{ pitch: 60, side: "R", finger: 2 }]);
  const far = assign(open(60), [tip(2, keyX(60) + 3)], [], [], prior);
  expect(far).toMatchObject({ reason: "range", chosen: null, contact: null });
  expect(assign(open(60), [], [], [], prior)).toMatchObject({
    reason: "busy",
    chosen: null,
    contact: null,
  });
  const taken = { ...open(62), chosen: { side: "R", finger: 2 } } as Decision;
  const only = [tip(2, keyX(60))];
  expect(assign(open(60), only, [taken], [], prior)).toMatchObject({
    reason: "busy",
    chosen: null,
  });
});

const crossing = () => [
  tip(1, keyX(60) - 1),
  tip(2, keyX(60) + 0.9),
  tip(3, keyX(60)),
  tip(4, keyX(60) + 0.5),
  tip(5, keyX(60) + 3),
];

it("lets independent assignment cross fingers", () => {
  const second = assign(open(62), crossing(), [], [], plain);
  const first = assign(open(60), crossing(), [], [], plain);
  expect([first.chosen?.finger, second.chosen?.finger]).toEqual([3, 2]);
});

it("avoids the crossing when notes are solved together", () => {
  const solved = assignGroup(
    [open(60), open(62)],
    crossing(),
    [],
    [],
    () => plain,
    profiles,
  );
  expect(solved.map((d) => d.chosen?.finger)).toEqual([3, 4]);
  expect(solved.map((d) => d.reason)).toEqual(["matched", "matched"]);
});

it("keeps a valid chord the same as independent assignment", () => {
  const tips = [tip(1, keyX(60)), tip(3, keyX(64)), tip(5, keyX(67))];
  const solved = assignGroup(
    [open(60), open(64), open(67)],
    tips,
    [],
    [],
    () => plain,
    profiles,
  );
  expect(solved.map((d) => d.chosen?.finger)).toEqual([1, 3, 5]);
});

it("respects held fingers outside the group and marks anatomy", () => {
  const held = { ...open(64), chosen: { side: "R", finger: 3 } } as Decision;
  const tips = [tip(4, keyX(60)), tip(2, keyX(60) + 0.3)];
  const solved = assignGroup(
    [open(60)],
    tips,
    [held],
    [],
    () => plain,
    profiles,
  );
  expect(solved.map((d) => d.chosen?.finger)).toEqual([2]);
  const wide = assignGroup(
    [open(60), open(72)],
    [tip(1, keyX(60)), tip(2, keyX(72))],
    [],
    [],
    () => plain,
    profiles,
  );
  expect(wide[1]).toMatchObject({
    reason: "anatomy",
    chosen: null,
    contact: null,
  });
});

it("keeps range and busy reasons for a group without candidates", () => {
  const solved = assignGroup([open(60)], [], [], [], () => plain, profiles);
  expect(solved[0]).toMatchObject({ reason: "busy", chosen: null });
  const far = assignGroup(
    [open(60)],
    [tip(2, keyX(60) + 3)],
    [],
    [],
    () => plain,
    profiles,
  );
  expect(far[0]).toMatchObject({ reason: "range", chosen: null });
});

it("keeps an ambiguous best note unmatched inside a group", () => {
  const twins = [tip(2, keyX(60) + 0.02), tip(3, keyX(60) + 0.03)];
  const solved = assignGroup(
    [open(60)],
    twins,
    [],
    [],
    () => withPrior([{ pitch: 60, side: "R", finger: 3 }]),
    profiles,
  );
  expect(solved[0]).toMatchObject({
    reason: "ambiguous",
    chosen: null,
    contact: null,
  });
});
