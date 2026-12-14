import { describe, expect, it } from "vitest";
import {
  HIT_LINE_RATIO,
  VISIBLE_SECONDS,
  blockRect,
  createLayout,
  isVisible,
  laneOf,
  songTime,
} from "./layout";

// Default range 60-84: 15 white keys. Width 1500 gives 100 px per white lane.
const layout = createLayout(1500, 800);

describe("createLayout", () => {
  it("puts the hit line at 85 % of the height", () => {
    expect(HIT_LINE_RATIO).toBe(0.85);
    expect(layout.hitY).toBe(680);
  });

  it("gives white keys equal wide lanes from the left edge", () => {
    expect(laneOf(layout, 60)).toEqual({ x: 0, width: 100, black: false });
    expect(laneOf(layout, 62)).toEqual({ x: 100, width: 100, black: false });
    expect(laneOf(layout, 71)).toEqual({ x: 600, width: 100, black: false });
    expect(laneOf(layout, 72)).toEqual({ x: 700, width: 100, black: false });
  });

  it("ends the last white lane at the canvas edge", () => {
    expect(laneOf(layout, 84)).toEqual({ x: 1400, width: 100, black: false });
  });

  it("centres a black lane on the border of its white neighbours", () => {
    // C# sits between C (0-100) and D (100-200): border at 100.
    const lane = laneOf(layout, 61);
    expect(lane).toEqual({ x: 70, width: 60, black: true });
  });

  it("leaves no black lane between E and F", () => {
    // F (65) follows E (64) directly: lane edges meet at 300.
    const e = laneOf(layout, 64);
    const f = laneOf(layout, 65);
    expect(e?.x).toBe(200);
    expect(f?.x).toBe(300);
  });

  it("puts A# (70) at the border of A and H", () => {
    // A is 69 (index 5, x 500-600), H is 71 (index 6, x 600-700).
    expect(laneOf(layout, 70)).toEqual({ x: 570, width: 60, black: true });
  });

  it("returns undefined outside the range", () => {
    expect(laneOf(layout, 59)).toBeUndefined();
    expect(laneOf(layout, 85)).toBeUndefined();
  });

  it("supports another range", () => {
    const small = createLayout(700, 400, 60, 71);
    expect(laneOf(small, 71)).toEqual({ x: 600, width: 100, black: false });
    expect(laneOf(small, 72)).toBeUndefined();
  });
});

describe("blockRect", () => {
  const pps = 680 / VISIBLE_SECONDS;

  it("puts the bottom of a block on the hit line at its start time", () => {
    const rect = blockRect(layout, { startSec: 2, durationSec: 1 }, 2);
    expect(rect.y + rect.height).toBe(680);
    expect(rect.height).toBe(pps);
  });

  it("puts a future block above the hit line", () => {
    const rect = blockRect(layout, { startSec: 3, durationSec: 0.5 }, 1);
    expect(rect.y + rect.height).toBe(680 - 2 * pps);
    expect(rect.height).toBe(0.5 * pps);
  });

  it("moves a block through the hit line after its start", () => {
    const rect = blockRect(layout, { startSec: 1, durationSec: 1 }, 1.5);
    expect(rect.y + rect.height).toBe(680 + 0.5 * pps);
  });
});

describe("isVisible", () => {
  it("accepts a block that crosses the hit line", () => {
    expect(isVisible(layout, { y: 600, height: 100 })).toBe(true);
  });

  it("rejects a block above the canvas", () => {
    expect(isVisible(layout, { y: -300, height: 100 })).toBe(false);
  });

  it("rejects a block below the canvas", () => {
    expect(isVisible(layout, { y: 800, height: 50 })).toBe(false);
  });
});

describe("songTime", () => {
  it("runs at wall time with speed 100 %", () => {
    expect(songTime(2000, 100)).toBe(2);
  });

  it("runs slower with a lower speed", () => {
    expect(songTime(2000, 50)).toBe(1);
    expect(songTime(4000, 25)).toBe(1);
  });
});
