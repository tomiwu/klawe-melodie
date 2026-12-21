import { isRecord, listOf, numbersOf, unit } from "./vision-parse";
import type { Point, TrackedHand } from "./types";

export type Box = readonly [number, number, number, number];

export interface MirageHand {
  readonly box: Box;
  readonly confidence: number;
}

export interface MirageResult {
  readonly hands: readonly MirageHand[];
  readonly handCount: number;
  readonly keyboardOcclusion: number;
  readonly activeZoneConfidence: number;
}

export interface Region {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const MAX_HANDS = 4;
const PADDING = 0.06;
const MIN_ZONE = 0.5;
const MIN_HAND = 0.5;
const MIN_SHARE = 0.5;
const BOOST = 0.1;
const TOLERANCE = 1e-6;

function fits([x = 0, y = 0, w = 0, h = 0]: readonly number[]):
  Box | undefined {
  const inside = x + w <= 1 + TOLERANCE && y + h <= 1 + TOLERANCE;
  return inside ? [x, y, w, h] : undefined;
}

function parseBox(value: unknown) {
  const numbers = numbersOf(value, 4, unit);
  return numbers && fits(numbers);
}

function parseHand(value: unknown): MirageHand | undefined {
  if (!isRecord(value)) return undefined;
  const box = parseBox(value["box"]);
  const confidence = unit(value["confidence"]);
  return box && confidence !== undefined ? { box, confidence } : undefined;
}

function parseHands(value: Record<string, unknown>) {
  const hands = listOf(value["hands"], parseHand, MAX_HANDS);
  return hands?.length === value["handCount"] ? hands : undefined;
}

function build(value: Record<string, unknown>): MirageResult | undefined {
  const hands = parseHands(value);
  const keyboardOcclusion = unit(value["keyboardOcclusion"]);
  const activeZoneConfidence = unit(value["activeZoneConfidence"]);
  if (hands === undefined || keyboardOcclusion === undefined) return undefined;
  if (activeZoneConfidence === undefined) return undefined;
  return {
    hands,
    handCount: hands.length,
    keyboardOcclusion,
    activeZoneConfidence,
  };
}

export function parseMirage(value: unknown) {
  return isRecord(value) ? build(value) : undefined;
}

function inside([x, y, w, h]: Box, p: Point) {
  return (
    p.x >= x - PADDING &&
    p.x <= x + w + PADDING &&
    p.y >= y - PADDING &&
    p.y <= y + h + PADDING
  );
}

function share(box: Box, points: readonly Point[]) {
  return points.filter((p) => inside(box, p)).length / points.length;
}

function support(hand: TrackedHand, boxes: readonly MirageHand[]) {
  const points = hand.image ?? hand.tips;
  const found = boxes.filter((m) => share(m.box, points) >= MIN_SHARE);
  return Math.max(0, ...found.map((m) => m.confidence));
}

function trusted(result: MirageResult | undefined) {
  if (!result || result.activeZoneConfidence < MIN_ZONE) return [];
  return result.hands.filter((hand) => hand.confidence >= MIN_HAND);
}

function boosted(hand: TrackedHand, confidence: number): TrackedHand {
  return { ...hand, score: Math.min(1, hand.score + BOOST * confidence) };
}

export function refineWithMirage(
  hands: readonly TrackedHand[],
  result: MirageResult | undefined,
  boostOnly = false,
): readonly TrackedHand[] {
  const boxes = trusted(result);
  if (boxes.length === 0) return hands;
  return hands.flatMap((hand) => {
    const confidence = support(hand, boxes);
    if (confidence > 0) return [boosted(hand, confidence)];
    return boostOnly ? [hand] : [];
  });
}

export function keyboardRoi(regions: readonly Region[]): Box | undefined {
  if (regions.length === 0) return undefined;
  const x0 = Math.max(0, Math.min(...regions.map((r) => r.x0)));
  const y0 = Math.max(0, Math.min(...regions.map((r) => r.y0)));
  const x1 = Math.min(1, Math.max(...regions.map((r) => r.x1)));
  const y1 = Math.min(1, Math.max(...regions.map((r) => r.y1)));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : undefined;
}
