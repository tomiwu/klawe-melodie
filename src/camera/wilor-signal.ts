import { MAX_POSE_WEIGHT } from "../world/pose-blend";
import { finite, isRecord, listOf, numbersOf, unit } from "./vision-parse";
import type { Joint, Side, TrackedHand } from "./types";

export interface WilorHand {
  readonly side: Side;
  readonly confidence: number;
  readonly joints: readonly Joint[];
}

export interface WilorResult {
  readonly hands: readonly WilorHand[];
}

export const JOINT_COUNT = 21;
const MAX_HANDS = 2;
const MAX_MM = 2000;
const MIN_CONFIDENCE = 0.5;
const SIDE_OF_LABEL: Readonly<Record<string, Side>> = { Left: "L", Right: "R" };

function toJoint([x = 0, y = 0, z = 0]: readonly number[]): Joint | undefined {
  const near = [x, y, z].every((v) => Math.abs(v) <= MAX_MM);
  return near ? { x: x / 1000, y: y / 1000, z: z / 1000 } : undefined;
}

function parseJoint(value: unknown) {
  const numbers = numbersOf(value, 3, finite);
  return numbers && toJoint(numbers);
}

function parseJoints(value: unknown) {
  const joints = listOf(value, parseJoint, JOINT_COUNT);
  return joints?.length === JOINT_COUNT ? joints : undefined;
}

function sideOf(label: unknown) {
  return typeof label === "string" ? SIDE_OF_LABEL[label] : undefined;
}

function fromRecord(value: Record<string, unknown>): WilorHand | undefined {
  const side = sideOf(value["handedness"]);
  const confidence = unit(value["confidence"]);
  const joints = parseJoints(value["joints"]);
  if (!side || confidence === undefined || !joints) return undefined;
  return { side, confidence, joints };
}

function parseHand(value: unknown) {
  return isRecord(value) ? fromRecord(value) : undefined;
}

export function parseWilor(value: unknown): WilorResult | undefined {
  if (!isRecord(value)) return undefined;
  const hands = listOf(value["hands"], parseHand, MAX_HANDS);
  return hands ? { hands } : undefined;
}

function matching(hand: TrackedHand, result: WilorResult) {
  const found = result.hands.filter(
    (m) => m.side === hand.side && m.confidence >= MIN_CONFIDENCE,
  );
  return found.sort((a, b) => b.confidence - a.confidence)[0];
}

function posed(hand: TrackedHand, result: WilorResult): TrackedHand {
  const match = hand.world?.length === JOINT_COUNT && matching(hand, result);
  if (!match) return hand;
  const pose = {
    joints: match.joints,
    weight: MAX_POSE_WEIGHT * match.confidence,
  };
  return { ...hand, cue: { ...hand.cue, pose } };
}

export function withPose(
  hands: readonly TrackedHand[],
  result: WilorResult | undefined,
): readonly TrackedHand[] {
  return result ? hands.map((hand) => posed(hand, result)) : hands;
}
