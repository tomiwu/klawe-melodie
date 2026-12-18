import {
  calibrate,
  startCalibration,
  type CalibrationState,
} from "./calibration";
import {
  judgeNote,
  sameFinger,
  type Expected,
  type Found,
  type Verdict,
} from "./judge";
import type { HandFrame, Range } from "./types";
import type { Calibration } from "./mapping";

export const MAX_MISSES = 4;

export interface CheckResult {
  step: CalibrationState["step"];
  verdict: Verdict | null;
}

export interface Checker {
  calibration: () => Calibration | null;
  press: (
    pitch: number,
    expected: Expected | null,
    frame: HandFrame | null,
  ) => CheckResult;
  step: () => CalibrationState["step"];
  reset: () => void;
}

function nextMisses(misses: number, verdict: Verdict): number {
  if (verdict.kind === "miss") return misses + 1;
  return verdict.kind === "skip" ? misses : 0;
}

function compare(expected: Expected | null, found: Found | null): Verdict {
  if (!found || !expected) return { kind: "skip" };
  return sameFinger(expected, found)
    ? { kind: "right" }
    : { kind: "wrong", expected, found };
}

export function createChecker(
  range: Range,
  assigned?: (pitch: number) => Found | null,
): Checker {
  let state: CalibrationState = startCalibration();
  let misses = 0;

  const calibrating = (pitch: number, frame: HandFrame | null): CheckResult => {
    if (frame !== null) state = calibrate(state, range, pitch, frame);
    return { step: state.step, verdict: null };
  };

  const judging = (
    calibration: Extract<CalibrationState, { step: "ready" }>["calibration"],
    pitch: number,
    expected: Expected | null,
    frame: HandFrame | null,
  ): CheckResult => {
    const verdict = assigned
      ? compare(expected, assigned(pitch))
      : judgeNote(frame, calibration, pitch, expected);
    misses = nextMisses(misses, verdict);
    if (misses >= MAX_MISSES) {
      misses = 0;
      state = startCalibration();
    }
    return { step: state.step, verdict };
  };

  return {
    press: (pitch, expected, frame) =>
      state.step === "ready"
        ? judging(state.calibration, pitch, expected, frame)
        : calibrating(pitch, frame),
    step: () => state.step,
    calibration: () => (state.step === "ready" ? state.calibration : null),
    reset: () => {
      state = startCalibration();
      misses = 0;
    },
  };
}
