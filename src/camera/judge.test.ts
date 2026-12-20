import { describe, expect, it } from "vitest";
import { frameOf, handWith } from "../../test/support/hand-frames";
import { judgeNote, nearestTip, sameFinger } from "./judge";
import type { Calibration } from "./mapping";

const calibration: Calibration = {
  low: { pitch: 60, point: { x: 0.1, y: 0.6 } },
  high: { pitch: 72, point: { x: 0.9, y: 0.6 } },
};
const at67 = { x: 0.1 + (0.8 * 4) / 7, y: 0.6 };

describe("nearestTip", () => {
  it("finds the hand and the finger nearest to a point", () => {
    const frame = frameOf(0, handWith("R", 3, { x: 0.5, y: 0.5 }));
    expect(nearestTip(frame, { x: 0.5, y: 0.5 })).toMatchObject({
      side: "R",
      finger: 3,
    });
    expect(nearestTip(frame, { x: 0.5, y: 0.5 })?.distance).toBeCloseTo(0);
  });

  it("looks at both hands", () => {
    const frame = frameOf(
      0,
      handWith("L", 2, { x: 0.2, y: 0.5 }),
      handWith("R", 4, { x: 0.7, y: 0.5 }),
    );
    expect(nearestTip(frame, { x: 0.72, y: 0.5 })).toMatchObject({
      side: "R",
      finger: 4,
    });
  });

  it("skips hands with a low score", () => {
    const frame = frameOf(0, handWith("R", 3, { x: 0.5, y: 0.5 }, 0.2));
    expect(nearestTip(frame, { x: 0.5, y: 0.5 })).toBeNull();
  });

  it("gives nothing for a frame without hands", () => {
    expect(nearestTip(frameOf(0), { x: 0, y: 0 })).toBeNull();
  });
});

describe("sameFinger", () => {
  it("compares the finger, and the hand when it is known", () => {
    expect(
      sameFinger({ hand: null, finger: 2 }, { side: "L", finger: 2 }),
    ).toBe(true);
    expect(sameFinger({ hand: "R", finger: 2 }, { side: "L", finger: 2 })).toBe(
      false,
    );
    expect(sameFinger({ hand: "R", finger: 2 }, { side: "R", finger: 3 })).toBe(
      false,
    );
    expect(sameFinger({ hand: "L", finger: 5 }, { side: "L", finger: 5 })).toBe(
      true,
    );
  });
});

describe("judgeNote", () => {
  const expected = { hand: null, finger: 3 } as const;

  it("is right when the expected finger is on the key", () => {
    const frame = frameOf(0, handWith("R", 3, at67));
    expect(judgeNote(frame, calibration, 67, expected)).toEqual({
      kind: "right",
    });
  });

  it("is wrong, with the expected and the found finger", () => {
    const frame = frameOf(0, handWith("R", 2, at67));
    expect(judgeNote(frame, calibration, 67, expected)).toEqual({
      kind: "wrong",
      expected,
      found: { side: "R", finger: 2 },
    });
  });

  it("does not judge a note without an expected finger", () => {
    const frame = frameOf(0, handWith("R", 2, at67));
    expect(judgeNote(frame, calibration, 67, null)).toEqual({ kind: "skip" });
  });

  it("does not choose between two fingers at the key", () => {
    const right = handWith("R", 3, at67);
    const left = handWith("L", 4, { ...at67, x: at67.x + 0.001 });
    for (const frame of [frameOf(0, right, left), frameOf(0, left, right)]) {
      expect(judgeNote(frame, calibration, 67, expected)).toEqual({
        kind: "skip",
      });
    }
  });

  it("does not judge when there is no frame or no sure hand", () => {
    expect(judgeNote(null, calibration, 67, expected)).toEqual({
      kind: "skip",
    });
    const weak = frameOf(0, handWith("R", 3, at67, 0.1));
    expect(judgeNote(weak, calibration, 67, expected)).toEqual({
      kind: "skip",
    });
    expect(judgeNote(frameOf(0), calibration, 67, expected)).toEqual({
      kind: "skip",
    });
  });

  it("counts a miss when no fingertip is near the key", () => {
    const frame = frameOf(0, handWith("R", 3, { x: 0.5, y: 0.05 }));
    expect(judgeNote(frame, calibration, 67, expected)).toEqual({
      kind: "miss",
    });
  });
});
