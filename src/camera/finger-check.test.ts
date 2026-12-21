import { describe, expect, it } from "vitest";
import { frameOf, handWith } from "../../test/support/hand-frames";
import {
  CameraFailure,
  createFingerCheck,
  FEEDBACK_MS,
  type CameraProblem,
  type CheckView,
  type Source,
} from "./finger-check";
import { keyPoint, type Calibration } from "./mapping";
import { pl } from "../i18n/pl";
import type { HandFrame } from "./types";

const range = { low: 60, high: 72 };
const calibration: Calibration = {
  low: { pitch: 60, point: { x: 0.1, y: 0.6 } },
  high: { pitch: 72, point: { x: 0.9, y: 0.6 } },
};

interface Timer {
  at: number;
  run: () => void;
  live: boolean;
}

function setup(open: () => Promise<Source>) {
  let now = 0;
  const timers: Timer[] = [];
  const views: CheckView[] = [];
  const check = createFingerCheck({
    open,
    clock: { now: () => now },
    schedule: (run, ms) => {
      const timer = { at: now + ms, run, live: true };
      timers.push(timer);
      return () => {
        timer.live = false;
      };
    },
    render: (view) => {
      views.push(view);
    },
  });
  const advance = (ms: number): void => {
    now += ms;
    for (const timer of timers) {
      if (timer.live && timer.at <= now) {
        timer.live = false;
        timer.run();
      }
    }
  };
  return {
    check,
    views,
    advance,
    last: () => views[views.length - 1],
    now: () => now,
    liveTimers: () => timers.filter((timer) => timer.live).length,
  };
}

function fakeSource(frames: () => HandFrame, costMs = 0) {
  const state = { closed: 0, detects: 0 };
  let clock: (ms: number) => void = () => undefined;
  const source: Source = {
    detect: (nowMs) => {
      state.detects += 1;
      clock(costMs);
      return { ...frames(), atMs: nowMs };
    },
    close: () => {
      state.closed += 1;
    },
  };
  return {
    source,
    state,
    onCost: (hook: (ms: number) => void) => {
      clock = hook;
    },
  };
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

describe("createFingerCheck", () => {
  it("starts calibration again on the same open stream without an old frame", async () => {
    const fake = fakeSource(() => frameOf(0));
    const test = setup(() => Promise.resolve(fake.source));
    test.check.reset?.();
    test.check.start(range);
    await flush();
    expect(test.check.closest?.(0)).not.toBeNull();
    test.check.reset?.();
    expect(test.check.closest?.(0)).toBeNull();
    expect(test.last()).toMatchObject({
      message: pl.camera.calibrateLow,
      dots: [],
      feedback: null,
    });
    expect(fake.state.closed).toBe(0);
    test.advance(100);
    expect(test.check.closest?.(100)).not.toBeNull();
  });
  it("samples a synthetic pose between delayed ticks without reusing stale camera data", async () => {
    for (const sampleOnDemand of [false, true]) {
      const { source } = fakeSource(() => frameOf(0));
      const test = setup(() => Promise.resolve({ ...source, sampleOnDemand }));
      test.check.start(range);
      await flush();
      expect(test.check.closest?.(378)).toEqual(
        sampleOnDemand ? frameOf(378) : null,
      );
    }
  });

  it("shows nothing and loads nothing before start", () => {
    let opened = 0;
    const test = setup(() => {
      opened += 1;
      return Promise.resolve(fakeSource(() => frameOf(0)).source);
    });
    expect(opened).toBe(0);
    expect(test.views).toEqual([]);
  });

  it("opens the source on start, then asks for the lowest key", async () => {
    const fake = fakeSource(() => frameOf(0));
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    expect(test.last()).toMatchObject({
      visible: true,
      message: pl.camera.calibrateLow,
    });
  });

  it("runs about 10 frames per second", async () => {
    const fake = fakeSource(() => frameOf(0));
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    for (let i = 0; i < 10; i += 1) test.advance(100);
    expect(fake.state.detects).toBeGreaterThanOrEqual(10);
    expect(fake.state.detects).toBeLessThanOrEqual(12);
  });

  it("buffers pushed frames without polling and ignores a previous run", async () => {
    const fake = fakeSource(() => frameOf(0));
    let publish: (frame: HandFrame) => void = () => undefined;
    fake.source.subscribe = (emit) => {
      publish = emit;
    };
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    expect(test.check.closest?.(0)).toBeNull();
    const frame = frameOf(16, handWith("R", 2, calibration.low.point));
    publish(frame);
    expect(test.check.closest?.(17)).toEqual(frame);
    expect(test.last()?.dots).toHaveLength(5);
    test.check.press(60, null, 17);
    expect(test.last()?.message).toBe(pl.camera.calibrateHigh);
    expect(test.liveTimers()).toBe(0);
    expect(fake.state.detects).toBe(0);
    const stale = publish;
    test.check.stop();
    expect(fake.state.closed).toBe(1);
    test.check.start(range);
    await flush();
    stale(frame);
    expect(test.check.closest?.(17)).toBeNull();
    expect(test.last()?.dots).toEqual([]);
  });

  it("lowers the rate when a frame takes long", async () => {
    const fake = fakeSource(() => frameOf(0), 150);
    const test = setup(() => Promise.resolve(fake.source));
    fake.onCost((ms) => {
      test.advance(ms);
    });
    test.check.start(range);
    await flush();
    for (let i = 0; i < 20; i += 1) test.advance(100);
    const slow = fake.state.detects;
    expect(slow).toBeLessThan(10);
  });

  it("calibrates with two presses, then judges and shows feedback", async () => {
    let frame = frameOf(0);
    const fake = fakeSource(() => frame);
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    frame = frameOf(0, handWith("R", 2, calibration.low.point));
    test.advance(100);
    test.check.press(60, null, test.now());
    expect(test.last()?.message).toBe(pl.camera.calibrateHigh);
    frame = frameOf(0, handWith("R", 2, calibration.high.point));
    test.advance(100);
    test.check.press(72, null, test.now());
    expect(test.last()?.message).toBeNull();
    const spot = keyPoint(calibration, 67);
    frame = frameOf(0, handWith("R", 3, spot));
    test.advance(100);
    test.check.press(67, { hand: null, finger: 3 }, test.now());
    expect(test.last()?.feedback).toEqual({
      kind: "right",
      text: pl.camera.right,
    });
    test.advance(FEEDBACK_MS);
    expect(test.last()?.feedback).toBeNull();
    frame = frameOf(0, handWith("R", 4, spot));
    test.advance(100);
    test.check.press(67, { hand: "R", finger: 3 }, test.now());
    expect(test.last()?.feedback).toEqual({
      kind: "wrong",
      text: pl.camera.wrong(3, "R"),
    });
  });

  it("draws the fingertip dots of the latest frame", async () => {
    const fake = fakeSource(() =>
      frameOf(0, handWith("L", 2, { x: 0.4, y: 0.5 })),
    );
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    test.advance(100);
    expect(test.last()?.dots).toHaveLength(5);
    expect(test.last()?.dots[1]).toMatchObject({ finger: 2, side: "L" });
  });

  it("stops the camera and the timers on stop", async () => {
    const fake = fakeSource(() => frameOf(0));
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    test.check.stop();
    expect(fake.state.closed).toBe(1);
    expect(test.liveTimers()).toBe(0);
    expect(test.last()).toMatchObject({ visible: false, dots: [] });
  });

  it("closes a camera that opens after stop", async () => {
    const fake = fakeSource(() => frameOf(0));
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    test.check.stop();
    await flush();
    expect(fake.state.closed).toBe(1);
    expect(test.liveTimers()).toBe(0);
  });

  it("starts again with a new calibration", async () => {
    const fake = fakeSource(() =>
      frameOf(0, handWith("R", 2, calibration.low.point)),
    );
    const test = setup(() => Promise.resolve(fake.source));
    test.check.start(range);
    await flush();
    test.advance(100);
    test.check.press(60, null, test.now());
    test.check.stop();
    test.check.start(range);
    await flush();
    expect(test.last()?.message).toBe(pl.camera.calibrateLow);
  });

  const problems: [CameraProblem, string][] = [
    ["noCamera", pl.camera.errors.noCamera],
    ["denied", pl.camera.errors.denied],
    ["model", pl.camera.errors.model],
  ];
  it.each(problems)(
    "says %s in Polish and does not run",
    async (problem, text) => {
      const test = setup(() => Promise.reject(new CameraFailure(problem)));
      test.check.start(range);
      await flush();
      expect(test.last()).toMatchObject({
        visible: true,
        message: text,
        dots: [],
      });
      expect(test.liveTimers()).toBe(0);
      test.check.press(60, null, 0);
    },
  );

  it("treats an unknown error as a model problem", async () => {
    const test = setup(() => Promise.reject(new Error("boom")));
    test.check.start(range);
    await flush();
    expect(test.last()?.message).toBe(pl.camera.errors.model);
  });

  it("ignores presses while it is off", () => {
    const test = setup(() => Promise.reject(new Error("never")));
    test.check.press(60, null, 0);
    expect(test.views).toEqual([]);
  });
});
