import { MAX_POSE_WEIGHT } from "../world/pose-blend";
import {
  finite,
  fixedList,
  isRecord,
  listOf,
  numbersOf,
  unit,
} from "./vision-parse";
import type { Joint, Side, TrackedHand } from "./types";

export interface WilorHand {
  readonly side: Side;
  readonly confidence: number;
  readonly joints: readonly Joint[];
  readonly vertices?: readonly Joint[];
  readonly faces?: readonly (readonly number[])[];
  readonly betas?: readonly number[];
}

export interface WilorResult {
  readonly hands: readonly WilorHand[];
}

export const JOINT_COUNT = 21;
const VERTEX_COUNT = 778;
const FACE_COUNT = 1538;
const BETA_COUNT = 10;
const MAX_HANDS = 2;
const MAX_MM = 2000;
const MIN_CONFIDENCE = 0.5;

function meters([x = 0, y = 0, z = 0]: readonly number[]): Joint {
  return { x: x / 1000, y: y / 1000, z: z / 1000 };
}

function parseJoint(value: unknown) {
  const numbers = numbersOf(value, 3, finite);
  return numbers?.every((v) => Math.abs(v) <= MAX_MM)
    ? meters(numbers)
    : undefined;
}

function index(value: unknown) {
  const number = finite(value);
  if (number === undefined || !Number.isInteger(number)) return undefined;
  return number >= 0 && number < VERTEX_COUNT ? number : undefined;
}

function parseFaces(value: unknown) {
  return fixedList(value, FACE_COUNT, (face) => numbersOf(face, 3, index));
}

function optional<T>(value: unknown, parse: (raw: unknown) => T | undefined) {
  return value === undefined ? undefined : (parse(value) ?? null);
}

function shape(value: Record<string, unknown>, shared: WilorHand["faces"]) {
  const vertices = optional(value["vertices"], (raw) =>
    fixedList(raw, VERTEX_COUNT, parseJoint),
  );
  const local = optional(value["faces"], parseFaces);
  if (vertices === null || local === null) return undefined;
  const faces = local ?? shared;
  if (!!vertices !== !!faces) return undefined;
  return { vertices, faces };
}

function sideOf(label: unknown): Side | undefined {
  if (label === "Left") return "L";
  if (label === "Right") return "R";
  return undefined;
}

function pose(value: Record<string, unknown>) {
  const side = sideOf(value["handedness"]);
  const confidence = unit(value["confidence"]);
  if (!side || confidence === undefined) return undefined;
  const joints = fixedList(value["joints"], JOINT_COUNT, parseJoint);
  return joints && { side, confidence, joints };
}

function parseHand(
  value: unknown,
  shared: WilorHand["faces"],
): WilorHand | undefined {
  if (!isRecord(value)) return undefined;
  const hand = pose(value);
  if (!hand) return undefined;
  const betas = optional(value["betas"], (raw) =>
    numbersOf(raw, BETA_COUNT, finite),
  );
  if (betas === null) return undefined;
  const mesh = shape(value, shared);
  return mesh && { ...hand, ...mesh, betas };
}

export function parseWilor(value: unknown): WilorResult | undefined {
  if (!isRecord(value)) return undefined;
  const shared = optional(value["manoFaces"], parseFaces);
  if (shared === null) return undefined;
  const hands = listOf(
    value["hands"],
    (hand) => parseHand(hand, shared),
    MAX_HANDS,
  );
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
