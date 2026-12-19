import { describe, expect, it } from "vitest";
import {
  LEARNED_RIG_PARAMS,
  handFeatures,
  predictHandResidual,
} from "./learnedModel";
import { stageX } from "../play3d/keyboard";
import type { Hand } from "../tracking/session";
import type { Joint, Side } from "../camera/types";

function joints(side: Side, centre: number, spread = 1): Joint[] {
  const sign = side === "R" ? 1 : -1;
  return Array.from({ length: 21 }, (_, i) => ({
    x: centre + sign * ((i % 5) - 2) * 0.3 * spread,
    y: 0.4 + (i % 3) * 0.1,
    z: 1 - Math.floor(i / 4) * 0.25,
  }));
}

function hand(side: Side, list: Joint[], scale = 4): Hand {
  return { side, state: "tracked", scale, joints: list, tips: [] };
}

function finite(values: number[]) {
  return values.every(Number.isFinite);
}

describe("learned rig parameters", () => {
  it("keeps the trained rig values", () => {
    expect(LEARNED_RIG_PARAMS).toEqual({
      handHeight: 1.85,
      handDepth: 3.65,
      forearmScaleZ: 0.45,
      forearmOffsetZ: 0.55,
      shiftSpan: 0.75,
    });
  });
});

describe("hand features", () => {
  it("builds 18 finite features for each side", () => {
    const right = handFeatures(hand("R", joints("R", 4)), []);
    const left = handFeatures(hand("L", joints("L", 4)), []);
    expect(right).toHaveLength(18);
    expect(finite(right) && finite(left)).toBe(true);
    expect(right[0]).toBe(1);
    expect(left[0]).toBe(-1);
    expect(right[13]).toBe(-(left[13] as number));
    expect(right[17]).toBe(1);
  });

  it("encodes a single white note", () => {
    const f = handFeatures(hand("R", joints("R", stageX(60))), [60]);
    expect(f.slice(8, 12)).toEqual([0.2, 0, 1, 0]);
  });

  it("encodes a single black note", () => {
    const f = handFeatures(hand("R", joints("R", stageX(61))), [61]);
    expect(f.slice(8, 12)).toEqual([0.2, 1, 0, 0]);
  });

  it("encodes a mixed chord span", () => {
    const f = handFeatures(hand("L", joints("L", stageX(62))), [60, 61, 64]);
    expect(f[8]).toBeCloseTo(0.6);
    expect(f[9]).toBe(1);
    expect(f[10]).toBe(1);
    expect(f[11]).toBeCloseTo((stageX(64) - stageX(60)) / 8);
  });

  it("caps the pressed count at five", () => {
    const f = handFeatures(
      hand("R", joints("R", stageX(64))),
      [60, 62, 64, 65, 67, 69, 71],
    );
    expect(f[8]).toBe(1);
  });

  it("ignores far and out of range pitches", () => {
    const f = handFeatures(hand("R", joints("R", stageX(60))), [90, 30, 100]);
    expect(f.slice(8, 12)).toEqual([0, 0, 0, 0]);
  });

  it("clamps the scale estimate", () => {
    const wide = handFeatures(hand("R", joints("R", 4, 20)), []);
    const flat = handFeatures(hand("R", joints("R", 4, 0)), []);
    expect(wide[16]).toBe(1.2);
    expect(flat[16]).toBe(0.95);
  });
});

describe("hand residual", () => {
  it("returns a neutral residual for missing joints", () => {
    const neutral = {
      dx: 0,
      dy: 0,
      dz: 0,
      scaleMul: 1,
      pitch: 0,
      roll: 0,
      yaw: 0,
    };
    expect(predictHandResidual(hand("R", []), [60])).toEqual(neutral);
    expect(
      predictHandResidual(hand("L", joints("L", 4).slice(0, 20)), []),
    ).toEqual(neutral);
  });

  it("predicts finite bounded values for both hands", () => {
    for (const side of ["L", "R"] as const) {
      for (const pressed of [[], [60], [60, 64, 67], [61, 63]]) {
        const r = predictHandResidual(hand(side, joints(side, 4)), pressed);
        expect(finite(Object.values(r))).toBe(true);
        expect(r.scaleMul).toBeGreaterThanOrEqual(0.72);
        expect(r.scaleMul).toBeLessThanOrEqual(1.35);
        expect(Math.abs(r.dx)).toBeLessThan(5);
        expect(Math.abs(r.pitch)).toBeLessThan(2);
      }
    }
  });

  it("is deterministic and reacts to pressed notes", () => {
    const h = hand("R", joints("R", stageX(60)));
    expect(predictHandResidual(h, [60])).toEqual(predictHandResidual(h, [60]));
    expect(predictHandResidual(h, [60])).not.toEqual(
      predictHandResidual(h, []),
    );
  });

  it("keeps the roll gain at zero", () => {
    expect(predictHandResidual(hand("R", joints("R", 4)), []).roll).toBe(0);
  });

  it("clamps the scale for extreme input", () => {
    const high = predictHandResidual(hand("R", joints("R", 4, 1e6)), []);
    const low = predictHandResidual(hand("R", joints("R", 4, -1e6)), []);
    for (const r of [high, low]) {
      expect(r.scaleMul).toBeGreaterThanOrEqual(0.72);
      expect(r.scaleMul).toBeLessThanOrEqual(1.35);
    }
  });
});
