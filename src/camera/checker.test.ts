import { describe, expect, it } from "vitest";
import { frameOf, handWith, shifted } from "../../test/support/hand-frames";
import { createChecker, MAX_MISSES } from "./checker";
import { keyPoint, type Calibration } from "./mapping";

const range = { low: 60, high: 72 };
const calibration: Calibration = {
  low: { pitch: 60, point: { x: 0.1, y: 0.6 } },
  high: { pitch: 72, point: { x: 0.9, y: 0.6 } },
};
const expected = { hand: null, finger: 3 } as const;

function calibrated(assigned?: Parameters<typeof createChecker>[1]) {
  const checker = createChecker(range, assigned);
  checker.press(60, null, frameOf(0, handWith("R", 2, calibration.low.point)));
  checker.press(72, null, frameOf(0, handWith("R", 2, calibration.high.point)));
  return checker;
}

describe("createChecker", () => {
  it("compares the lesson only with the assigned finger", () => {
    const checker = calibrated((n) =>
      n === 67 ? { side: "L", finger: 3 } : null,
    );
    expect(checker.press(67, expected, null).verdict?.kind).toBe("right");
    expect(
      checker.press(67, { ...expected, hand: "R" }, null).verdict?.kind,
    ).toBe("wrong");
    expect(checker.press(69, expected, null).verdict?.kind).toBe("skip");
  });

  it("does not use a nearby finger when the detector has no match", () => {
    const checker = calibrated(() => null);
    const spot = keyPoint(calibration, 67);
    for (const finger of [3, 4]) {
      const frame = frameOf(0, handWith("R", finger, spot));
      expect(checker.press(67, expected, frame)).toEqual({
        step: "ready",
        verdict: { kind: "skip" },
      });
    }
  });

  it("asks for the two keys in turn, then judges", () => {
    const checker = createChecker(range);
    expect(checker.step()).toBe("low");
    const first = checker.press(
      60,
      null,
      frameOf(0, handWith("R", 2, calibration.low.point)),
    );
    expect(first).toEqual({ step: "high", verdict: null });
    checker.press(
      72,
      null,
      frameOf(0, handWith("R", 2, calibration.high.point)),
    );
    expect(checker.step()).toBe("ready");
  });

  it("judges a note once calibrated", () => {
    const checker = calibrated();
    const spot = keyPoint(calibration, 67);
    const right = checker.press(
      67,
      expected,
      frameOf(0, handWith("R", 3, spot)),
    );
    expect(right.verdict).toEqual({ kind: "right" });
    const wrong = checker.press(
      67,
      expected,
      frameOf(0, handWith("R", 4, spot)),
    );
    expect(wrong.verdict?.kind).toBe("wrong");
  });

  it("does not judge without a frame", () => {
    expect(calibrated().press(67, expected, null).verdict).toEqual({
      kind: "skip",
    });
  });

  it("asks again after many misses in a row, and finds the moved camera", () => {
    const checker = calibrated();
    const far = frameOf(0, handWith("R", 3, { x: 0.5, y: 0.05 }));
    for (let i = 1; i < MAX_MISSES; i += 1) {
      expect(checker.press(67, expected, far).verdict).toEqual({
        kind: "miss",
      });
      expect(checker.step()).toBe("ready");
    }
    const last = checker.press(67, expected, far);
    expect(last.step).toBe("low");
    expect(checker.step()).toBe("low");
    const moved = shifted(
      frameOf(0, handWith("R", 2, calibration.low.point)),
      0.2,
      -0.1,
    );
    expect(checker.press(60, null, moved).step).toBe("high");
  });

  it("does not count a note with no frame as a miss", () => {
    const checker = calibrated();
    for (let i = 0; i < MAX_MISSES * 2; i += 1)
      checker.press(67, expected, null);
    expect(checker.step()).toBe("ready");
  });

  it("starts the count again after a good note", () => {
    const checker = calibrated();
    const far = frameOf(0, handWith("R", 3, { x: 0.5, y: 0.05 }));
    const near = frameOf(0, handWith("R", 3, keyPoint(calibration, 67)));
    for (let i = 1; i < MAX_MISSES; i += 1) checker.press(67, expected, far);
    checker.press(67, expected, near);
    for (let i = 1; i < MAX_MISSES; i += 1) checker.press(67, expected, far);
    expect(checker.step()).toBe("ready");
  });

  it("can be reset", () => {
    const checker = calibrated();
    checker.reset();
    expect(checker.step()).toBe("low");
  });
});
