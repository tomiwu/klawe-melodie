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

it("skips fingers without an estimate", () => {
  const partial = tipHeights({
    ...base,
    cue: { tipHeightMm: [undefined, 60] },
  });
  const plain = tipHeights(base);
  expect(partial[0]).toBe(plain[0]);
  expect(partial[1]).toBeGreaterThan(plain[1] ?? 0);
});
