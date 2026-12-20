import { describe, expect, it } from "vitest";
import {
  LEARNED_RIG_PARAMS,
  handFeatures,
  predictHandResidual,
  smoothResidual,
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
      handHeight: 1.9,
      handDepth: 3.8,
      scaleMul: 1.1,
      forearmScaleZ: 0.35,
      forearmOffsetZ: 0.4,
      shiftSpan: 0.75,
      temporalAlpha: 0.55,
      thumbHoverY: 0.22,
      thumbConeDeg: 22,
      thumbMcpMinDeg: 2,
      thumbIpMinDeg: 8,
      thumbIpMaxDeg: 64,
      thumbDownBias: 0.35,
    });
  });
});

describe("hand features", () => {
  it("builds 26 finite features for each side", () => {
    const right = handFeatures(hand("R", joints("R", 4)), []);
    const left = handFeatures(hand("L", joints("L", 4)), []);
    expect(right).toHaveLength(26);
    expect(finite(right) && finite(left)).toBe(true);
    expect(right[0]).toBe(1);
    expect(left[0]).toBe(-1);
    expect(right[13]).toBe(-(left[13] as number));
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

  it("encodes thumb context and per finger offsets", () => {
    const list = joints("R", 4);
    const f = handFeatures(hand("R", list), []);
    const at = (i: number) => list[i] as Joint;
    expect(f[17]).toBeCloseTo((at(8).x - at(4).x) / 3);
    expect(f[18]).toBeCloseTo((at(4).z - at(8).z) / 3);
    expect(f[19]).toBeCloseTo((at(4).x - at(2).x) / 2);
    expect(f[20]).toBeCloseTo((at(4).z - at(2).z) / 2);
    expect(f[21]).toBeGreaterThanOrEqual(0);
    expect(f[21]).toBeLessThanOrEqual(1);
    expect(f[22]).toBe(at(4).z < 0.8 ? 1 : 0);
    expect(f[23]).toBeCloseTo((at(20).x - at(16).x) / 3);
  });

  it("marks a thumb resting forward as on a black key", () => {
    const list = joints("R", 4).map((j, i) => (i === 4 ? { ...j, z: 0.2 } : j));
    expect(handFeatures(hand("R", list), [])[22]).toBe(1);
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
    const neutral = Object.fromEntries(
      Object.keys(predictHandResidual(hand("R", joints("R", 4)), [])).map(
        (key) => [key, key === "scaleMul" ? 1 : 0],
      ),
    );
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

  it("predicts all 17 residuals with disabled finger gains at zero", () => {
    const r = predictHandResidual(hand("R", joints("R", 4)), [60]);
    expect(Object.keys(r)).toHaveLength(17);
    expect(r.roll).not.toBe(0);
    expect(r.thumbDy).not.toBe(0);
    expect(r.thumbTuck).not.toBe(0);
    expect(r.thumbCurl).not.toBe(0);
    expect(r.thumbDx).toBe(0);
    expect(
      [r.indexDx, r.indexDz, r.middleDz, r.ringDz, r.pinkyDx].map(Math.abs),
    ).toEqual([0, 0, 0, 0, 0]);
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

describe("smoothResidual", () => {
  const base = predictHandResidual(hand("R", joints("R", 4)), []);
  const other = { ...base, dx: base.dx + 1, scaleMul: base.scaleMul + 0.2 };

  it("returns the next residual without history", () => {
    expect(smoothResidual(undefined, other, 0.55)).toBe(other);
  });

  it("blends every field with an exponential average", () => {
    const mixed = smoothResidual(base, other, 0.55);
    expect(mixed.dx).toBeCloseTo(base.dx + 0.55);
    expect(mixed.scaleMul).toBeCloseTo(base.scaleMul + 0.11);
    expect(mixed.yaw).toBeCloseTo(base.yaw);
  });

  it("keeps the previous value at alpha zero and follows at one", () => {
    expect(smoothResidual(base, other, 0)).toEqual(base);
    expect(smoothResidual(base, other, 1)).toEqual(other);
  });
});
