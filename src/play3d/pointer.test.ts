import { describe, expect, it } from "vitest";
import { createPointerKeys, toNdc } from "./pointer";

function setup(hit: number | null = 64) {
  const calls: string[] = [];
  const picks: [number, number][] = [];
  const keys = createPointerKeys({
    pick: (x, y) => {
      picks.push([x, y]);
      return hit;
    },
    input: {
      down: (pitch) => calls.push(`down ${String(pitch)}`),
      up: (pitch) => calls.push(`up ${String(pitch)}`),
    },
  });
  return { keys, calls, picks };
}

describe("pointer keys", () => {
  it("presses the picked key and releases it on up", () => {
    const { keys, calls, picks } = setup();
    keys.down(1, 0.2, -0.4);
    keys.up(1);
    expect(picks).toEqual([[0.2, -0.4]]);
    expect(calls).toEqual(["down 64", "up 64"]);
  });

  it("ignores a press that hits no key", () => {
    const { keys, calls } = setup(null);
    keys.down(1, 0, 0);
    keys.up(1);
    expect(calls).toEqual([]);
  });

  it("ignores an up of an unknown pointer", () => {
    const { keys, calls } = setup();
    keys.up(9);
    expect(calls).toEqual([]);
  });

  it("releases a held key when the same pointer presses again", () => {
    const { keys, calls } = setup();
    keys.down(1, 0, 0);
    keys.down(1, 0, 0);
    expect(calls).toEqual(["down 64", "up 64", "down 64"]);
  });

  it("releases all keys", () => {
    const { keys, calls } = setup();
    keys.down(1, 0, 0);
    keys.down(2, 0, 0);
    keys.releaseAll();
    keys.releaseAll();
    expect(calls.filter((call) => call.startsWith("up"))).toHaveLength(2);
  });
});

describe("toNdc", () => {
  const box = { left: 100, top: 50, width: 400, height: 200 };

  it("maps the corners and the centre", () => {
    expect(toNdc({ x: 100, y: 50 }, box)).toEqual({ x: -1, y: 1 });
    expect(toNdc({ x: 500, y: 250 }, box)).toEqual({ x: 1, y: -1 });
    expect(toNdc({ x: 300, y: 150 }, box)).toEqual({ x: 0, y: -0 });
  });

  it("does not divide by zero", () => {
    const flat = { left: 0, top: 0, width: 0, height: 0 };
    expect(Number.isFinite(toNdc({ x: 3, y: 3 }, flat).x)).toBe(true);
  });
});
