import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import type { TrackedHand } from "../camera/types";
import { nominal } from "./camera";
import { lift } from "./lift";

const camera = nominal(1280, 720);
const base = fixtureFrame(0, 1000).hands[0] as TrackedHand;

const tipHeights = (hand: TrackedHand) =>
  lift(camera, hand).tips.map((t) => t.measured.y);

it("leaves the lift unchanged without a cue", () => {
  expect(tipHeights({ ...base, cue: {} })).toEqual(tipHeights(base));
});

it("moves fingertip heights toward the shadow estimate", () => {
  const high = tipHeights({
    ...base,
    cue: { tipHeightMm: [60, 60, 60, 60, 60] },
  });
  const plain = tipHeights(base);
  expect(high[1]).toBeGreaterThan(plain[1] ?? 0);
});

it("moves the rigid hand by the mean of the fingers that have an estimate", () => {
  const partial = tipHeights({
    ...base,
    cue: { tipHeightMm: [undefined, 60] },
  });
  const plain = tipHeights(base);
  const shift = (i: number) => (partial[i] ?? 0) - (plain[i] ?? 0);
  expect(shift(1)).toBeGreaterThan(0);
  expect(shift(0)).toBeCloseTo(shift(1), 9);
});

const raised = (hand: TrackedHand, mm: number) =>
  (hand.world ?? []).map((p, i) => ({
    ...p,
    y: p.y - (i > 0 && i % 4 === 0 ? mm / 1000 : 0),
  }));

it("moves fingertip heights toward the WiLoR-mini pose", () => {
  const joints = raised(base, 20);
  const posed = tipHeights({ ...base, cue: { pose: { joints, weight: 0.4 } } });
  const plain = tipHeights(base);
  expect(posed.some((v, i) => v > (plain[i] ?? 0))).toBe(true);
});

it("ignores a pose cue when the hand has no world joints", () => {
  const flat: TrackedHand = {
    side: base.side,
    score: base.score,
    tips: base.tips,
  };
  const pose = { joints: raised(base, 20), weight: 0.4 };
  expect(tipHeights({ ...flat, cue: { pose } })).toEqual(tipHeights(flat));
});

it("keeps the hand count and tips of the observation with a pose cue", () => {
  const pose = { joints: raised(base, 20), weight: 0.4 };
  const hand = lift(camera, { ...base, cue: { pose } });
  expect(hand.tips).toHaveLength(base.tips.length);
  expect(hand.side).toBe(lift(camera, base).side);
});
