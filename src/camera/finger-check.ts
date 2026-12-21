import { pl } from "../i18n/pl";
import { createChecker, type Checker, type CheckResult } from "./checker";
import { createFrameBuffer } from "./frame-buffer";
import type { Expected, Verdict } from "./judge";
import { createPacer } from "./pacer";
import type { HandFrame, Range, Side } from "./types";

export const FEEDBACK_MS = 1500;
const BUFFER_MS = 300;
const MAX_GAP_MS = 250;

export type CameraProblem = "noCamera" | "denied" | "model";

export class CameraFailure extends Error {
  readonly problem: CameraProblem;

  constructor(problem: CameraProblem) {
    super(problem);
    this.problem = problem;
  }
}

const PROBLEMS: readonly CameraProblem[] = ["noCamera", "denied", "model"];

export interface Source {
  schedule?: CheckDeps["schedule"];
  sampleOnDemand?: boolean;
  subscribe?: (emit: (frame: HandFrame) => void) => void;
  detect: (nowMs: number) => HandFrame;
  close: () => void;
}

interface Dot {
  x: number;
  y: number;
  finger: number;
  side: Side;
}

interface Feedback {
  kind: "right" | "wrong";
  text: string;
}

export interface CheckView {
  visible: boolean;
  message: string | null;
  feedback: Feedback | null;
  dots: readonly Dot[];
}

export interface CheckDeps {
  assigned?: Parameters<typeof createChecker>[1];
  onCalibration?: (value: ReturnType<Checker["calibration"]>) => void;
  open: () => Promise<Source>;
  clock: { now: () => number };
  schedule: (run: () => void, ms: number) => () => void;
  render: (view: CheckView) => void;
}

export interface FingerCheck {
  reset?: () => void;
  closest?: (now: number) => HandFrame | null;
  start: (range: Range) => void;
  stop: () => void;
  press: (pitch: number, expected: Expected | null, nowMs: number) => void;
}

const HIDDEN: CheckView = {
  visible: false,
  message: null,
  feedback: null,
  dots: [],
};

const PROMPTS: Readonly<Record<string, string | null>> = {
  low: pl.camera.calibrateLow,
  high: pl.camera.calibrateHigh,
  ready: null,
};

function problemOf(error: unknown): CameraProblem {
  const problem =
    typeof error === "object" && error !== null && "problem" in error
      ? error.problem
      : null;
  return PROBLEMS.find((item) => item === problem) ?? "model";
}

function dotsOf(frame: HandFrame): Dot[] {
  return frame.hands.flatMap((hand) =>
    hand.tips.map((tip, index) => ({
      x: tip.x,
      y: tip.y,
      finger: index + 1,
      side: hand.side,
    })),
  );
}

function feedbackOf(verdict: Verdict | null): Feedback | null {
  if (verdict?.kind === "right") {
    return { kind: "right", text: pl.camera.right };
  }
  if (verdict?.kind !== "wrong") return null;
  const { finger, hand } = verdict.expected;
  return { kind: "wrong", text: pl.camera.wrong(finger, hand) };
}

interface Run {
  checker: Checker;
  source: Source | null;
  cancel: () => void;
  stopped: boolean;
}

export function createFingerCheck(deps: CheckDeps): FingerCheck {
  const buffer = createFrameBuffer(BUFFER_MS);
  const pacer = createPacer();
  let run: Run | null = null;
  let view: CheckView = HIDDEN;
  let cancelFeedback: () => void = () => undefined;

  const show = (change: Partial<CheckView>): void => {
    view = { ...view, ...change };
    deps.render(view);
  };

  const prompt = (step: CheckResult["step"]): string | null =>
    PROMPTS[step] ?? null;

  const receive = (current: Run, frame: HandFrame): void => {
    if (current.stopped) return;
    buffer.push(frame);
    show({ dots: dotsOf(frame) });
  };

  const tick = (current: Run, source: Source): void => {
    const startMs = deps.clock.now();
    const frame = source.detect(startMs);
    pacer.record(deps.clock.now() - startMs);
    receive(current, frame);
    current.cancel = (source.schedule ?? deps.schedule)(() => {
      tick(current, source);
    }, pacer.interval());
  };

  const opened = (current: Run, source: Source): void => {
    if (current.stopped) {
      source.close();
      return;
    }
    current.source = source;
    show({ message: prompt(current.checker.step()) });
    if (source.subscribe) {
      source.subscribe((frame) => {
        receive(current, frame);
      });
      return;
    }
    tick(current, source);
  };

  const failed = (current: Run, error: unknown): void => {
    if (current.stopped) return;
    show({ message: pl.camera.errors[problemOf(error)] });
  };

  const showResult = (result: CheckResult): void => {
    cancelFeedback();
    const feedback = feedbackOf(result.verdict);
    show({ message: prompt(result.step), feedback });
    if (feedback === null) return;
    cancelFeedback = deps.schedule(() => {
      show({ feedback: null });
    }, FEEDBACK_MS);
  };

  const closest = (now: number) =>
    run?.source?.sampleOnDemand
      ? run.source.detect(now)
      : buffer.closest(now, MAX_GAP_MS);
  return {
    closest,
    reset: () => {
      if (!run?.source) return;
      buffer.clear();
      cancelFeedback();
      run.checker.reset();
      show({ message: prompt(run.checker.step()), feedback: null, dots: [] });
    },
    start: (range) => {
      if (run !== null) return;
      const current: Run = {
        checker: createChecker(range, deps.assigned),
        source: null,
        cancel: () => undefined,
        stopped: false,
      };
      run = current;
      show({ visible: true, message: null, feedback: null, dots: [] });
      deps.open().then(
        (source) => {
          opened(current, source);
        },
        (error: unknown) => {
          failed(current, error);
        },
      );
    },
    stop: () => {
      const current = run;
      if (current === null) return;
      current.stopped = true;
      current.cancel();
      current.source?.close();
      cancelFeedback();
      buffer.clear();
      run = null;
      show(HIDDEN);
    },
    press: (pitch, expected, nowMs) => {
      if (run?.source == null) return;
      const frame = closest(nowMs);
      showResult(run.checker.press(pitch, expected, frame));
      deps.onCalibration?.(run.checker.calibration());
    },
  };
}
