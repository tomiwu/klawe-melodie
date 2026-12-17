import type { Calibration, Anchor } from "./mapping";
import { MIN_SCORE } from "./judge";
import type { HandFrame, Point, Range } from "./types";

export type CalibrationState =
  | { step: "low" }
  | { step: "high"; low: Anchor }
  | { step: "ready"; calibration: Calibration };

const INDEX_FINGER = 1;

type Pick = (a: Point, b: Point) => Point;

const leftmost: Pick = (a, b) => (b.x < a.x ? b : a);
const rightmost: Pick = (a, b) => (b.x > a.x ? b : a);

export function startCalibration(): CalibrationState {
  return { step: "low" };
}

function indexTip(frame: HandFrame, pick: Pick): Point | null {
  const tips = frame.hands
    .filter((hand) => hand.score >= MIN_SCORE)
    .flatMap((hand) => hand.tips[INDEX_FINGER] ?? []);
  return tips.length === 0 ? null : tips.reduce(pick);
}

function afterLow(range: Range, anchor: Anchor): CalibrationState {
  if (range.low !== range.high) return { step: "high", low: anchor };
  return { step: "ready", calibration: { low: anchor, high: anchor } };
}

function lowStep(
  state: CalibrationState,
  range: Range,
  pitch: number,
  frame: HandFrame,
): CalibrationState {
  const point = pitch === range.low ? indexTip(frame, leftmost) : null;
  return point === null ? state : afterLow(range, { pitch, point });
}

function highStep(
  state: Extract<CalibrationState, { step: "high" }>,
  range: Range,
  pitch: number,
  frame: HandFrame,
): CalibrationState {
  const point = pitch === range.high ? indexTip(frame, rightmost) : null;
  if (point === null) return state;
  return {
    step: "ready",
    calibration: { low: state.low, high: { pitch, point } },
  };
}

export function calibrate(
  state: CalibrationState,
  range: Range,
  pitch: number,
  frame: HandFrame,
): CalibrationState {
  if (state.step === "low") return lowStep(state, range, pitch, frame);
  if (state.step === "high") return highStep(state, range, pitch, frame);
  return state;
}
