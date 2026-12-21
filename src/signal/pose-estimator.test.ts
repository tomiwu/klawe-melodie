import { expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import { projectPose } from "../hands3d/anatomy";
import type { Hand, Id, Output } from "../tracking/session";
import { livePipeline } from "./pipeline";
import { liveWindow } from "../world/playing-zone";
import { poseEstimator } from "./pose-estimator";

function sample(x = 4, flex = 0, turn = 0, height = 3) {
  const wrist = new Vector3(x, height, 6);
  const angles = new Float64Array(18);
  angles[0] = flex;
  const orientation = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    turn,
  );
  const hand: Hand = {
    state: "tracked",
    side: "R",
    scale: 1,
    joints: [],
    tips: Array.from({ length: 5 }, (_, i) => ({
      finger: (i + 1) as Id["finger"],
      side: "R",
      measured: wrist,
      under: null,
    })),
  };
  return projectPose(hand, { wrist, angles, orientation });
}

function frame(captureId?: number, ...hands: Hand[]): Output {
  return {
    captureId,
    hands,
    changes: [],
    held: [],
    calibration: null,
    drift: false,
    t: 0,
  };
}

it("consumes each capture once and predicts until a reversal", () => {
  const pipeline = livePipeline();
  const a = frame(1, sample());
  const b = frame(2, sample(5, 0.2, 0.2));
  pipeline.measure(a, 0, 0.5);
  expect(pipeline.display(a, 10).predictionHorizonMs).toBe(0);
  pipeline.measure(b, 30, 0.7);
  const display = () => pipeline.display(b, 51);
  const first = display();
  expect(first.rootSolveMs).toBe(0.7);
  expect(first.ikMs).toBeGreaterThanOrEqual(0);
  expect(first.predictionHorizonMs).toBe(16);
  expect(first.output?.hands[0]?.joints[0]?.x).toBeGreaterThan(5);
  expect(display().rootSolveMs).toBeUndefined();
  expect(display().output).toEqual(first.output);
  pipeline.measure(frame(2, sample(12)), 53, 0);
  expect(display().output).toEqual(first.output);
  const c = frame(3, sample());
  pipeline.measure(c, 60, 0.5);
  const reverse = pipeline.display(c, 76);
  expect(reverse.output?.hands[0]?.joints[0]?.x).toBeCloseTo(4, 1);
  expect(reverse.predictionHorizonMs).toBe(0);
  pipeline.reset();
  expect(pipeline.display(undefined, 80).output).toBeUndefined();
});

it("holds and fades missing evidence but hides a measured exit immediately", () => {
  const estimator = poseEstimator();
  const display = (now: number) => estimator.display(frame(), now);
  estimator.measure(frame(undefined, sample()), 0);
  expect(display(0).visibility.R).toBe(0);
  estimator.measure(frame(1, sample()), 20);
  estimator.measure(frame(2), 50);
  expect(display(80).visibility.R).toBe(1);
  expect(display(80).poseCaptureId).toBe(1);
  expect(display(145).visibility.R).toBeCloseTo(0.5);
  expect(display(200).visibility.R).toBe(0);
  expect(display(200).poseCaptureId).toBeUndefined();
  estimator.measure(frame(3, sample(7)), 220);
  const early = display(225).predictionHorizonMs;
  expect(early).toBeGreaterThan(0);
  expect(display(310).predictionHorizonMs).toBeGreaterThan(0);
  expect(display(310).predictionHorizonMs).toBeLessThan(16);
  estimator.measure(frame(4, sample(50)), 320);
  expect(display(321).output?.hands).toEqual([]);
  estimator.measure(frame(5, sample()), 340);
  expect(display(341).visibility.R).toBe(1);
});

it("keeps each identity separate across a gap in the camera stream", () => {
  const estimator = poseEstimator();
  const other = { ...sample(9), playerId: "second" };
  estimator.measure(frame(1, sample(), other), 0);
  estimator.measure(frame(2, sample(5)), 25);
  const mixed = estimator.display(frame(), 45);
  expect(mixed.poseCaptureId).toBe(2);
  expect(mixed.output?.hands.map((h) => h.state)).toEqual(["tracked", "stale"]);
  estimator.measure(frame(3, sample(8)), 150);
  expect(estimator.display(frame(), 165).predictionHorizonMs).toBeGreaterThan(
    0,
  );
});

it("bounds articulation and rotation independently of translation", () => {
  const estimator = poseEstimator();
  const view = (now: number) => estimator.display(frame(), now);
  estimator.measure(frame(1, sample()), 0);
  estimator.measure(frame(2, sample(4, 0.4)), 30);
  expect(view(50).predictionHorizonMs).toBe(8);
  estimator.measure(frame(3, sample(4, 0.4, 0.2)), 60);
  expect(view(80).predictionHorizonMs).toBe(10);
  estimator.measure(frame(4, sample(4, 1, 0, 0.5)), 60);
  const tips = view(70).output?.hands[0]?.tips ?? [];
  expect(Math.min(...tips.map((t) => t.measured.y))).toBeCloseTo(0);
});

it("keeps the pad above a black key without lateral attraction", () => {
  const estimator = poseEstimator();
  const hand = sample(4, 0, 0, 0.1);
  const tip = hand.tips[2];
  if (!tip) throw new Error("Missing middle finger");
  tip.under = 68;
  const input = frame(1, hand);
  estimator.measure(input, 0);
  const shown = estimator.display(input, 0).output?.hands[0]?.tips[2];
  expect(shown?.measured.x).toBeCloseTo(tip.measured.x);
  expect(shown?.measured.y).toBeGreaterThan(tip.measured.y);
});

it("predicts at 60 Hz when capture to arrival latency is 40 to 120 ms", () => {
  for (const latency of [40, 80, 120]) {
    const estimator = poseEstimator();
    estimator.measure(frame(1, sample()), 0, latency);
    estimator.measure(frame(2, sample(5)), 33, 33 + latency);
    for (let step = 0; step < 4; step++) {
      const now = 33 + latency + step * 16;
      const view = estimator.display(frame(), now);
      expect(view.predictionHorizonMs).toBeGreaterThan(0);
      expect(view.visibility.R).toBe(1);
    }
  }
});

it("decays the prediction to zero once arrivals stop", () => {
  const estimator = poseEstimator();
  estimator.measure(frame(1, sample()), 0, 100);
  estimator.measure(frame(2, sample(5)), 33, 133);
  const horizon = (now: number) =>
    estimator.display(frame(), now).predictionHorizonMs;
  const held = horizon(133 + liveWindow.holdMs);
  const fading = horizon(133 + liveWindow.holdMs + liveWindow.fadeMs / 2);
  expect(held).toBe(16);
  expect(fading).toBeGreaterThan(0);
  expect(fading).toBeLessThan(held);
  expect(horizon(133 + liveWindow.holdMs + liveWindow.fadeMs)).toBe(0);
});

it("keeps velocity across a single dropped camera frame", () => {
  const estimator = poseEstimator();
  estimator.measure(frame(1, sample()), 0);
  estimator.measure(frame(2, sample(5)), 33);
  estimator.measure(frame(3, sample(6)), 200);
  expect(estimator.display(frame(), 210).predictionHorizonMs).toBeGreaterThan(
    0,
  );
});

function spread(oneEuro: boolean, predict = true) {
  const estimator = poseEstimator(() => ({ oneEuro, predict }));
  const xs: number[] = [];
  for (let i = 1; i <= 40; i++) {
    const t = i * 16;
    estimator.measure(frame(i, sample(4 + (i % 2 ? 0.3 : -0.3))), t);
    const shown = estimator.display(frame(), t).output?.hands[0];
    xs.push(shown?.tips[0]?.measured.x ?? 0);
  }
  const tail = xs.slice(20);
  return Math.max(...tail) - Math.min(...tail);
}

it("smooths stationary jitter with One-Euro before prediction", () => {
  expect(spread(true)).toBeLessThan(spread(false) / 2);
});

function toggled(states: boolean[]) {
  let index = 0;
  const estimator = poseEstimator(() => ({
    oneEuro: states[index] ?? false,
    predict: true,
  }));
  const xs = [4, 4, 9, 9];
  xs.forEach((x, i) => {
    index = i;
    estimator.measure(frame(i + 1, sample(x)), i * 16);
  });
  return estimator.display(frame(), 48).output?.hands[0]?.tips[0]?.measured.x;
}

it("restarts the One-Euro filters when the smoothing is switched off", () => {
  const restarted = toggled([true, true, false, true]);
  expect(restarted).toBeCloseTo(toggled([false, false, false, false]) ?? 0, 6);
});

it("does not predict when prediction is off", () => {
  const estimator = poseEstimator(() => ({ oneEuro: false, predict: false }));
  estimator.measure(frame(1, sample()), 0);
  estimator.measure(frame(2, sample(5)), 33);
  expect(estimator.display(frame(), 50).predictionHorizonMs).toBe(0);
});

it("passes estimator options through the live pipeline", () => {
  const pipeline = livePipeline(() => ({ oneEuro: false, predict: false }));
  pipeline.measure(frame(1, sample()), 0, 1);
  pipeline.measure(frame(2, sample(5)), 33, 1);
  expect(pipeline.display(frame(), 50).predictionHorizonMs).toBe(0);
});
