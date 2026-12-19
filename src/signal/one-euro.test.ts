import { expect, it } from "vitest";
import {
  EURO_DEFAULTS,
  clampDt,
  oneEuro,
  oneEuro3,
  smoothing,
} from "./one-euro";

it("uses the documented default parameters", () => {
  expect(EURO_DEFAULTS).toEqual({ minCutoff: 1.2, beta: 0.35, dCutoff: 1 });
});

it("keeps the time step inside safe limits", () => {
  expect(clampDt(0)).toBeCloseTo(1 / 120);
  expect(clampDt(-1)).toBeCloseTo(1 / 120);
  expect(clampDt(0.1)).toBe(0.1);
  expect(clampDt(5)).toBe(0.25);
  expect(clampDt(NaN)).toBeCloseTo(1 / 120);
  expect(clampDt(Infinity)).toBeCloseTo(1 / 120);
});

it("gives a smoothing factor between zero and one that grows with cutoff", () => {
  const low = smoothing(1, 1 / 60);
  const high = smoothing(10, 1 / 60);
  expect(low).toBeGreaterThan(0);
  expect(high).toBeLessThan(1);
  expect(high).toBeGreaterThan(low);
});

it("returns the first sample and a constant signal unchanged", () => {
  const filter = oneEuro();
  expect(filter.next(3, 0.016)).toBe(3);
  for (let i = 0; i < 20; i++) expect(filter.next(3, 0.016)).toBe(3);
});

it("lags behind a step and approaches it", () => {
  const filter = oneEuro();
  filter.next(0, 0.016);
  const first = filter.next(1, 0.016);
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(0.5);
  let value = first;
  for (let i = 0; i < 300; i++) value = filter.next(1, 0.016);
  expect(value).toBeGreaterThan(0.99);
});

it("reduces jitter more at rest than a fast move", () => {
  const calm = oneEuro();
  const quick = oneEuro();
  calm.next(0, 0.016);
  quick.next(0, 0.016);
  const slowLag = 0.02 - calm.next(0.02, 0.016);
  const fastLag = 1 - quick.next(1, 0.016);
  expect(slowLag / 0.02).toBeGreaterThan(fastLag);
});

it("follows high speed with less lag when beta grows", () => {
  const stiff = oneEuro({ beta: 0 });
  const agile = oneEuro({ beta: 5 });
  let a = 0;
  let b = 0;
  for (let i = 0; i < 30; i++) {
    a = stiff.next(i * 0.1, 0.016);
    b = agile.next(i * 0.1, 0.016);
  }
  expect(b).toBeGreaterThan(a);
});

it("clamps a long time step", () => {
  const filter = oneEuro();
  filter.next(0, 0.016);
  const jump = filter.next(1, 100);
  const same = oneEuro();
  same.next(0, 0.016);
  expect(jump).toBeCloseTo(same.next(1, 0.25));
});

it("forgets history on reset", () => {
  const filter = oneEuro();
  filter.next(0, 0.016);
  filter.next(5, 0.016);
  filter.reset();
  expect(filter.next(9, 0.016)).toBe(9);
  expect(filter.next(9, 0.016)).toBe(9);
});

it("filters the three axes of a joint on their own", () => {
  const filter = oneEuro3();
  expect(filter.next({ x: 1, y: 2, z: 3 }, 0.016)).toEqual({
    x: 1,
    y: 2,
    z: 3,
  });
  const next = filter.next({ x: 2, y: 2, z: 3 }, 0.016);
  expect(next.x).toBeGreaterThan(1);
  expect(next.x).toBeLessThan(2);
  expect(next.y).toBe(2);
  expect(next.z).toBe(3);
  filter.reset();
  expect(filter.next({ x: 7, y: 7, z: 7 }, 0.016)).toEqual({
    x: 7,
    y: 7,
    z: 7,
  });
});
