import { expect, it } from "vitest";
import { fixtureFrame } from "./fixture";
import type { TrackedHand } from "./types";
import { JOINT_COUNT, parseWilor, withPose } from "./wilor-signal";

const hand = fixtureFrame(0, 1000).hands[0] as TrackedHand;

const mm = (shift = 0) =>
  Array.from({ length: JOINT_COUNT }, (_, i) => [i + shift, 2 * i, -i]);

const raw = (patch: Record<string, unknown> = {}) => ({
  hands: [{ handedness: "Left", confidence: 0.9, joints: mm(), ...patch }],
});

const parsed = (patch: Record<string, unknown> = {}) => parseWilor(raw(patch));

it("parses 21 joints and converts millimeters to meters", () => {
  const result = parsed();
  expect(result?.hands[0]?.side).toBe("L");
  expect(result?.hands[0]?.joints).toHaveLength(JOINT_COUNT);
  expect(result?.hands[0]?.joints[1]).toEqual({
    x: 0.001,
    y: 0.002,
    z: -0.001,
  });
  expect(parsed({ handedness: "Right" })?.hands[0]?.side).toBe("R");
});

it.each([
  ["a string", "x"],
  ["no hand list", {}],
  [
    "too many hands",
    { hands: [raw().hands[0], raw().hands[0], raw().hands[0]] },
  ],
  ["an unknown handedness", raw({ handedness: "Both" })],
  ["a non-string handedness", raw({ handedness: 1 })],
  ["a bad confidence", raw({ confidence: 3 })],
  ["20 joints", raw({ joints: mm().slice(1) })],
  ["a joint with 2 values", raw({ joints: [...mm().slice(1), [1, 2]] })],
  ["a joint that is not a list", raw({ joints: [...mm().slice(1), "x"] })],
  ["a joint with text", raw({ joints: [...mm().slice(1), [1, 2, "x"]] })],
  ["a joint with a bad x", raw({ joints: [...mm().slice(1), ["x", 2, 3]] })],
  ["a joint with a bad y", raw({ joints: [...mm().slice(1), [1, "x", 3]] })],
  ["a joint far away", raw({ joints: [...mm().slice(1), [9000, 0, 0]] })],
  ["a hand that is not an object", { hands: ["x"] }],
])("rejects %s", (_, value) => {
  expect(parseWilor(value)).toBeUndefined();
});

function worldLike(shift: number) {
  return (hand.world ?? []).map((p) => ({ x: p.x + shift, y: p.y, z: p.z }));
}

function resultFor(side: "L" | "R", confidence: number, shift = 0) {
  const joints = worldLike(shift).map((p) => [
    p.x * 1000,
    p.y * 1000,
    p.z * 1000,
  ]);
  return parseWilor({
    hands: [
      {
        handedness: side === "L" ? "Left" : "Right",
        confidence,
        joints,
      },
    ],
  });
}

it("adds a bounded pose cue to the matching real hand", () => {
  const [posed] = withPose([hand], resultFor(hand.side, 0.8));
  expect(posed?.cue?.pose?.joints).toHaveLength(JOINT_COUNT);
  expect(posed?.cue?.pose?.weight).toBeCloseTo(0.32);
  expect(posed?.tips).toBe(hand.tips);
});

it("keeps other cues on the hand", () => {
  const cued = { ...hand, cue: { tipHeightMm: [1] } };
  const [posed] = withPose([cued], resultFor(hand.side, 1));
  expect(posed?.cue?.tipHeightMm).toEqual([1]);
});

it("does nothing without a result", () => {
  const hands = [hand];
  expect(withPose(hands, undefined)).toBe(hands);
});

it("ignores weak, other-side and world-less hands", () => {
  const other = hand.side === "L" ? "R" : "L";
  expect(withPose([hand], resultFor(hand.side, 0.4))[0]).toBe(hand);
  expect(withPose([hand], resultFor(other, 1))[0]).toBe(hand);
  const flat: TrackedHand = {
    side: hand.side,
    score: hand.score,
    tips: hand.tips,
  };
  expect(withPose([flat], resultFor(hand.side, 1))[0]).toBe(flat);
});

it("never creates a hand", () => {
  expect(withPose([], resultFor("L", 1))).toEqual([]);
});

it("prefers the most confident match", () => {
  const joints = mm();
  const both = parseWilor({
    hands: [
      { handedness: "Left", confidence: 0.6, joints },
      { handedness: "Left", confidence: 0.9, joints },
    ],
  });
  const [posed] = withPose([{ ...hand, side: "L" }], both);
  expect(posed?.cue?.pose?.weight).toBeCloseTo(0.36);
});
