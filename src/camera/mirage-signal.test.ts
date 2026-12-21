import { expect, it } from "vitest";
import { fixtureFrame } from "./fixture";
import {
  keyboardRoi,
  parseMirage,
  refineWithMirage,
  type MirageResult,
} from "./mirage-signal";
import type { TrackedHand } from "./types";

const hand = fixtureFrame(0, 1000).hands[0] as TrackedHand;
const points = hand.image ?? hand.tips;
const xs = points.map((p) => p.x);
const ys = points.map((p) => p.y);
const left = Math.min(...xs);
const top = Math.min(...ys);
const around = [
  left,
  top,
  Math.max(...xs) - left,
  Math.max(...ys) - top,
] as const;

const raw = {
  hands: [{ box: [0.1, 0.2, 0.3, 0.4], confidence: 0.8 }],
  handCount: 1,
  keyboardOcclusion: 0.2,
  activeZoneConfidence: 0.9,
};

const close = (v: number): number => expect.closeTo(v, 9) as number;

const result = (patch: Partial<MirageResult> = {}): MirageResult => ({
  hands: [{ box: around, confidence: 0.9 }],
  handCount: 1,
  keyboardOcclusion: 0.1,
  activeZoneConfidence: 0.9,
  ...patch,
});

it("parses a piano-only reply", () => {
  expect(parseMirage(raw)).toEqual({
    hands: [{ box: [0.1, 0.2, 0.3, 0.4], confidence: 0.8 }],
    handCount: 1,
    keyboardOcclusion: 0.2,
    activeZoneConfidence: 0.9,
  });
});

it.each([
  ["a string", "x"],
  ["an unavailable reply", { available: false, reason: "none" }],
  ["a wrong hand count", { ...raw, handCount: 2 }],
  ["a missing hand list", { ...raw, hands: undefined }],
  [
    "a box with 3 numbers",
    { ...raw, hands: [{ box: [0, 0, 1], confidence: 1 }] },
  ],
  [
    "a box that is not a list",
    { ...raw, hands: [{ box: "x", confidence: 1 }] },
  ],
  [
    "a box outside the frame",
    { ...raw, hands: [{ box: [0.5, 0, 0.6, 0.1], confidence: 1 }] },
  ],
  [
    "a box below the frame",
    { ...raw, hands: [{ box: [0, 0.5, 0.1, 0.6], confidence: 1 }] },
  ],
  [
    "a box with a bad width",
    { ...raw, hands: [{ box: [0, 0, "x", 0.1], confidence: 1 }] },
  ],
  [
    "a box with a bad height",
    { ...raw, hands: [{ box: [0, 0, 0.1, "x"], confidence: 1 }] },
  ],
  [
    "a box with a bad x",
    { ...raw, hands: [{ box: ["x", 0, 0.1, 0.1], confidence: 1 }] },
  ],
  [
    "a box with a bad y",
    { ...raw, hands: [{ box: [0, "x", 0.1, 0.1], confidence: 1 }] },
  ],
  ["a hand without a confidence", { ...raw, hands: [{ box: [0, 0, 1, 1] }] }],
  ["a hand that is not an object", { ...raw, hands: ["x"] }],
  [
    "too many hands",
    { ...raw, handCount: 5, hands: Array(5).fill(raw.hands[0]) },
  ],
  ["a bad occlusion", { ...raw, keyboardOcclusion: 2 }],
  ["a bad active zone", { ...raw, activeZoneConfidence: "x" }],
])("rejects %s", (_, value) => {
  expect(parseMirage(value)).toBeUndefined();
});

it("keeps hands when Mirage has no trusted box", () => {
  const hands = [hand];
  expect(refineWithMirage(hands, undefined)).toBe(hands);
  expect(refineWithMirage(hands, result({ hands: [] }))).toBe(hands);
  expect(refineWithMirage(hands, result({ activeZoneConfidence: 0.3 }))).toBe(
    hands,
  );
  expect(
    refineWithMirage(
      hands,
      result({ hands: [{ box: around, confidence: 0.4 }] }),
    ),
  ).toBe(hands);
});

it("raises the presence score of a hand inside a confident box", () => {
  const [refined] = refineWithMirage([{ ...hand, score: 0.6 }], result());
  expect(refined?.score).toBeCloseTo(0.69);
  const [capped] = refineWithMirage([{ ...hand, score: 0.99 }], result());
  expect(capped?.score).toBe(1);
});

it("drops a hand that lies outside every confident box", () => {
  const far = result({
    hands: [{ box: [0.9, 0.9, 0.05, 0.05], confidence: 0.9 }],
  });
  expect(refineWithMirage([hand], far)).toEqual([]);
  expect(refineWithMirage([hand], far, true)).toEqual([hand]);
});

it("uses the fingertips when a hand has no image joints", () => {
  const bare: TrackedHand = {
    side: hand.side,
    score: hand.score,
    tips: hand.tips,
  };
  const tips = bare.tips;
  const box = [
    Math.min(...tips.map((p) => p.x)),
    Math.min(...tips.map((p) => p.y)),
    1,
    1,
  ] as const;
  const kept = refineWithMirage(
    [bare],
    result({ hands: [{ box, confidence: 0.9 }] }),
  );
  expect(kept).toHaveLength(1);
});

it("never creates a hand from a box", () => {
  expect(refineWithMirage([], result())).toEqual([]);
  expect(
    refineWithMirage(
      [],
      result({ hands: [{ box: [0, 0, 1, 1], confidence: 1 }] }),
    ),
  ).toEqual([]);
});

it("builds the keyboard region from key boxes", () => {
  expect(
    keyboardRoi([
      { x0: 0.1, x1: 0.4, y0: 0.5, y1: 0.7 },
      { x0: 0.3, x1: 0.9, y0: 0.55, y1: 0.8 },
    ]),
  ).toEqual([0.1, 0.5, 0.8, 0.3].map(close));
  expect(keyboardRoi([])).toBeUndefined();
  expect(keyboardRoi([{ x0: 0.5, x1: 0.5, y0: 0, y1: 1 }])).toBeUndefined();
  expect(keyboardRoi([{ x0: -1, x1: 2, y0: -1, y1: 2 }])).toEqual([0, 0, 1, 1]);
});
