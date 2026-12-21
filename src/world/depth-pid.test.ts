import { expect, it } from "vitest";
import { depthPid, neutral } from "./depth-pid";

it("pulls in proportion to error, integrates bias and damps motion", () => {
  const small = depthPid(neutral, 1, 5);
  expect(depthPid(neutral, 2, 5).velocity).toBeCloseTo(2 * small.velocity);
  expect(small.integral).toBeCloseTo(0.005);
  const biased = depthPid({ ...neutral, integral: 1 }, 1, 5);
  expect(biased.velocity).toBeGreaterThan(small.velocity);
  const moving = depthPid({ ...neutral, velocity: 10 }, 1, 5);
  expect(moving.velocity).toBeLessThan(10);
  expect(depthPid(small, 2, 0)).toBe(small);
  expect(depthPid(small, 2, -1)).toBe(small);
  expect(neutral).toEqual({ offsetMm: 0, velocity: 0, integral: 0 });
});

it.each([-1, 1])(
  "limits speed, windup and long pauses in direction %i",
  (sign) => {
    const state = depthPid(neutral, sign * 240, 620);
    expect(state.integral).toBe(sign * 4);
    expect(state.velocity).toBe(sign * 180);
    expect(Math.abs(state.offsetMm)).toBeLessThanOrEqual(18);
    expect(depthPid(state, -sign * 240, 50).velocity * sign).toBeLessThan(0);
  },
);

it.each([160, 620, 900])(
  "settles without overshoot with targets every %i ms",
  (interval) => {
    let state = neutral;
    for (let t = 0; t < interval * 4; t += 10) {
      const target = t < interval ? 12 : -8;
      const next = depthPid(state, target, 10);
      expect(next.offsetMm).toBeLessThanOrEqual(12);
      expect(next.offsetMm).toBeGreaterThanOrEqual(-8);
      expect(Math.abs(next.offsetMm - state.offsetMm)).toBeLessThanOrEqual(1.8);
      state = next;
    }
    expect(state).toEqual({ ...neutral, offsetMm: -8 });
  },
);
