import type { Hand } from "../songs/types";
import { keyPoint, type Calibration } from "./mapping";
import type { HandFrame, Point, Side } from "./types";

export const MIN_SCORE = 0.5;
export const MAX_DISTANCE = 0.12;

export interface Expected {
  readonly hand: Hand | null;
  readonly finger: number;
}

export interface Found {
  readonly side: Side;
  readonly finger: number;
}

export interface NearestTip extends Found {
  readonly distance: number;
}

export type Verdict =
  | { kind: "skip" }
  | { kind: "miss" }
  | { kind: "right" }
  | { kind: "wrong"; expected: Expected; found: Found };

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function nearestTip(frame: HandFrame, target: Point): NearestTip | null {
  const tips = frame.hands
    .filter((hand) => hand.score >= MIN_SCORE)
    .flatMap((hand) =>
      hand.tips.map((tip, index) => ({
        side: hand.side,
        finger: index + 1,
        distance: distance(tip, target),
      })),
    );
  return tips.reduce<NearestTip | null>(
    (best, tip) => (best === null || tip.distance < best.distance ? tip : best),
    null,
  );
}

export function sameFinger(expected: Expected, found: Found): boolean {
  const handFits = expected.hand === null || expected.hand === found.side;
  return handFits && expected.finger === found.finger;
}

function verdictFor(tip: NearestTip, expected: Expected): Verdict {
  if (tip.distance > MAX_DISTANCE) return { kind: "miss" };
  if (sameFinger(expected, tip)) return { kind: "right" };
  return {
    kind: "wrong",
    expected,
    found: { side: tip.side, finger: tip.finger },
  };
}

export function judgeNote(
  frame: HandFrame | null,
  calibration: Calibration,
  pitch: number,
  expected: Expected | null,
): Verdict {
  if (frame === null || expected === null) return { kind: "skip" };
  const tip = nearestTip(frame, keyPoint(calibration, pitch));
  return tip === null ? { kind: "skip" } : verdictFor(tip, expected);
}
