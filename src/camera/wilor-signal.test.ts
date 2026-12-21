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

const vertices = Array.from({ length: 778 }, (_, i) => [i, i * 2, -i]);
const faces = Array.from({ length: 1538 }, () => [0, 1, 777]);
const betas = Array.from({ length: 10 }, (_, i) => i - 5);

it("parses MANO vertices in meters and shares one validated topology across hands", () => {
  const result = parseWilor({
    hands: [
      ...raw({ vertices, betas }).hands,
      ...raw({ handedness: "Right", vertices }).hands,
    ],
    manoFaces: faces,
  });
  const left = result?.hands[0];
  expect(left?.vertices).toHaveLength(778);
  expect(left?.vertices?.[777]).toEqual({ x: 0.777, y: 1.554, z: -0.777 });
  expect(left?.faces).toEqual(faces);
  expect(left?.faces).toBe(result?.hands[1]?.faces);
  expect(left?.betas).toEqual(betas);
  expect(result?.hands[1]?.betas).toBeUndefined();
});

it("accepts per-hand faces and shape-only coefficients", () => {
  expect(parsed({ vertices, faces })?.hands[0]?.faces).toEqual(faces);
  expect(parsed({ betas })?.hands[0]?.betas).toEqual(betas);
});

it.each([
  ["missing faces", { vertices }],
  ["missing vertices", { faces }],
  ["remote vertex", { vertices: [[9999, 0, 0], ...vertices.slice(1)], faces }],
  ["missing vertex", { vertices: vertices.slice(1) }],
  ["extra vertex", { vertices: [...vertices, [1, 2, 3]] }],
  ["short vertex", { vertices: [[1, 2], ...vertices.slice(1)] }],
  ["bad vertex", { vertices: [[0, NaN, 0], ...vertices.slice(1)] }],
  ["short topology", { faces: faces.slice(1) }],
  ["quad", { faces: [[1, 2, 3, 4], ...faces.slice(1)] }],
  ["bad beta count", { betas: betas.slice(1) }],
  ["nonfinite beta", { betas: [Infinity, ...betas.slice(1)] }],
  ["null mesh", { vertices: null }],
])("rejects a %s even when the joints are valid", (_, patch) => {
  expect(parsed(patch)).toBeUndefined();
});

it.each([-1, 778, 0.5, NaN, "1"])("rejects face index %s", (index) => {
  const invalid = [[0, 1, index], ...faces.slice(1)];
  expect(parseWilor({ ...raw(), manoFaces: invalid })).toBeUndefined();
  expect(
    parseWilor({ ...raw({ faces: invalid }), manoFaces: faces }),
  ).toBeUndefined();
});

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
  ["an inherited key", raw({ handedness: "toString" })],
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
