import { describe, expect, it } from "vitest";
import { board, keyAt, keyContact, pitchMm, toStage, toWorld } from "./keys";

describe("GO:KEYS profile", () => {
  it("centres the white row and orders all 61 pitches from left to right", () => {
    const keys = board();
    expect(keys.map((k) => k.midi)).toEqual(
      Array.from({ length: 61 }, (_, i) => 36 + i),
    );
    const whites = keys.filter((k) => !k.black);
    expect(whites).toHaveLength(36);
    expect(keys.map((k) => k.x)).toEqual(
      keys.map((k) => k.x).sort((a, b) => a - b),
    );
    whites.forEach((k, i) => {
      expect(k.x).toBeCloseTo((i - 17.5) * 22.8);
      expect(k.depth).toBe(136.8);
      expect(k.width).toBeLessThan(pitchMm);
      expect(k.top[0]?.z).toBe(0);
    });
    expect(keyAt(96).top).toHaveLength(4);
  });

  it("leaves room for the raised offset black keys in each octave", () => {
    const blacks = board().filter((k) => k.black);
    expect(blacks).toHaveLength(25);
    for (const k of blacks) {
      expect(k.top).toHaveLength(4);
      expect(k.top[0]?.y).toBe(11);
      expect(k.depth).toBe(82);
      expect(k.width).toBe(13);
      const back = (midi: number) =>
        keyAt(midi)
          .top.filter((p) => p.z === -136.8)
          .map((p) => p.x);
      expect(Math.max(...back(k.midi - 1))).toBeLessThan(k.x - k.width / 2);
      expect(Math.min(...back(k.midi + 1))).toBeGreaterThan(k.x + k.width / 2);
    }
    expect(keyAt(61).x).toBeLessThan(-3 * pitchMm);
    expect(keyAt(63).x).toBeGreaterThan(-2 * pitchMm);
  });

  it.each([35, 60.5, 97])("rejects invalid pitch %i", (midi) => {
    expect(() => keyAt(midi)).toThrow(RangeError);
  });

  it("keeps stage coordinates in white pitches with C4 at x=0.5", () => {
    expect(toStage({ x: 0, y: 0, z: 0 })).toEqual({ x: 4, y: 0, z: 3 });
    const stage = { x: 0.5, y: 1, z: -3 };
    const world = toWorld(stage);
    expect(world.x).toBeCloseTo(keyAt(60).x);
    expect(world.y).toBe(22.8);
    expect(world.z).toBeCloseTo(-136.8);
    const result = toStage(world);
    expect(result.x).toBeCloseTo(stage.x, 10);
    expect(result.y).toBe(stage.y);
    expect(result.z).toBe(stage.z);
  });

  it("uses independent travel fractions and does not change the resting board", () => {
    const held = board(
      new Map([
        [60, 0.5],
        [61, 2],
        [62, -1],
      ]),
    );
    expect(held[24]?.angle).toBeCloseTo(keyAt(60, 1).angle / 2);
    expect(held[25]?.down).toBe(1);
    expect(held[26]?.down).toBe(0);
    expect(keyAt(60).down).toBe(0);
  });

  it.each([
    [60, -10],
    [61, 4],
  ])("hinges the top of %i at its back edge", (midi, y) => {
    const key = keyAt(midi, 1);
    expect(key.top[0]?.y).toBeCloseTo(y);
    const rear = key.top.filter((p) => p.z === -136.8);
    expect(rear).toHaveLength(2);
    expect(rear).toEqual(keyAt(midi).top.filter((p) => p.z === -136.8));
  });
});

describe("nearest key contact", () => {
  it("preserves off-centre touches and clips outside points to the front edge", () => {
    const point = { x: 0.7, y: 2, z: 2 };
    const contact = keyContact(60, point, 0);
    expect(contact.x).toBeCloseTo(point.x, 10);
    expect(contact.y).toBe(0);
    expect(contact.z).toBe(point.z);
    expect(keyContact(60, { ...point, z: 5 }, 0).z).toBeCloseTo(3);
  });

  it("finds the closer of the notch wall and the wide front section", () => {
    const nearBlack = (z: number) => toStage({ x: keyAt(61).x - 6, y: 10, z });
    const wall = toWorld(keyContact(60, nearBlack(-100), 0));
    expect(wall.x).toBeCloseTo(keyAt(61).x - 7.5);
    expect(wall.z).toBeCloseTo(-100);
    const front = toWorld(keyContact(60, nearBlack(-54), 0));
    expect(front.z).toBeCloseTo(-53.8);
    expect(front.x).toBeCloseTo(keyAt(61).x - 6);
  });

  it.each([60, 61])(
    "projects onto the tilted surface of %i along its normal",
    (midi) => {
      const k = keyAt(midi, 1);
      const sin = Math.sin(k.angle);
      const cos = Math.cos(k.angle);
      const p = {
        x: k.x + 1,
        y: (k.black ? 11 : 0) - 40 * sin,
        z: -136.8 + 40 * cos,
      };
      const above = toStage({ ...p, y: p.y + 5 * cos, z: p.z + 5 * sin });
      const contact = toWorld(keyContact(midi, above));
      expect(contact.x).toBeCloseTo(p.x);
      expect(contact.y).toBeCloseTo(p.y);
      expect(contact.z).toBeCloseTo(p.z);
    },
  );
});
