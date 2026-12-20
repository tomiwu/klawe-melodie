import { describe, expect, it } from "vitest";
import { judgeNote } from "./judge";
import { keyCentre, keyPoint, type Calibration } from "./mapping";

const calibration: Calibration = {
  low: { pitch: 60, point: { x: 0.1, y: 0.6 } },
  high: { pitch: 72, point: { x: 0.9, y: 0.4 } },
};

describe("keyCentre", () => {
  it("counts white key widths from C", () => {
    expect(keyCentre(60) - keyCentre(60)).toBe(0);
    expect(keyCentre(62) - keyCentre(60)).toBe(1);
    expect(keyCentre(72) - keyCentre(60)).toBe(7);
  });

  it("puts a black key between its two white neighbours", () => {
    expect(keyCentre(61)).toBeCloseTo((keyCentre(60) + keyCentre(62)) / 2);
    expect(keyCentre(70)).toBeCloseTo((keyCentre(69) + keyCentre(71)) / 2);
  });
});

describe("keyPoint", () => {
  it.each([0.1, 0.9])("judges a vertical key row starting at %s", (y) => {
    const cal = {
      low: { pitch: 60, point: { x: 0.4, y } },
      high: { pitch: 84, point: { x: 0.4, y: 1 - y } },
    };
    const tip = { x: 0.4, y: 0.5 };
    const frame = {
      atMs: 10,
      hands: [{ side: "L" as const, score: 1, tips: [tip] }],
    };
    expect(keyPoint(cal, 72).y).toBeCloseTo(tip.y);
    expect(judgeNote(frame, cal, 72, { hand: "L", finger: 1 })).toEqual({
      kind: "right",
    });
  });

  it("gives the anchors at their own keys", () => {
    expect(keyPoint(calibration, 60)).toEqual({ x: 0.1, y: 0.6 });
    expect(keyPoint(calibration, 72)).toEqual({ x: 0.9, y: 0.4 });
  });

  it("puts the other keys on the line by keyboard position", () => {
    const middle = keyPoint(calibration, 67);
    expect(middle.x).toBeCloseTo(0.1 + (0.8 * 4) / 7);
    expect(middle.y).toBeCloseTo(0.6 - (0.2 * 4) / 7);
  });

  it("extends the line outside the two anchors", () => {
    expect(keyPoint(calibration, 59).x).toBeLessThan(0.1);
  });

  it("gives the low point when both anchors are one key", () => {
    const single: Calibration = {
      low: { pitch: 64, point: { x: 0.5, y: 0.5 } },
      high: { pitch: 64, point: { x: 0.5, y: 0.5 } },
    };
    expect(keyPoint(single, 70)).toEqual({ x: 0.5, y: 0.5 });
  });
});
