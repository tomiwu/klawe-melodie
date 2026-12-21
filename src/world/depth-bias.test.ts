import { Vector3 } from "three";
import { expect, it } from "vitest";
import { depthBias } from "./depth-bias";
import { pitchMm } from "./keys";

function sample() {
  const filter = depthBias(600);
  const origin = new Vector3();
  function at(now: number) {
    const [point] = filter.translate([origin], now);
    if (!point) throw Error("Missing wrist");
    return new Vector3().copy(point).multiplyScalar(pitchMm);
  }
  return { at, filter };
}

it("follows the critical step response independent of render cadence", () => {
  const target = new Vector3(3, 4, -5);
  for (const step of [10, 37, 1000]) {
    const { at, filter } = sample();
    filter.set(target.clone().divideScalar(pitchMm), 600);
    let last = 0;
    for (let t = 600; t < 1600; t += step) {
      const elapsed = (t - 600) / 1000;
      const fraction = 1 - (1 + 12 * elapsed) * Math.exp(-12 * elapsed);
      const position = at(t);
      expect(position.length()).toBeGreaterThanOrEqual(last);
      expect(
        position.distanceTo(target.clone().multiplyScalar(fraction)),
      ).toBeLessThan(1e-9);
      last = position.length();
    }
    expect(at(1600).distanceTo(target)).toBeLessThan(0.001);
    expect(at(1599)).toEqual(at(1600));
  }
});

it("limits vector length, preserves velocity on a reversal and bounds repeated outliers", () => {
  const { at, filter } = sample();
  const target = new Vector3(3, 4, 5);
  filter.set(target, 600);
  const first = at(650);
  filter.set(target.clone().negate(), 650);
  expect(at(650)).toEqual(first);
  expect(at(651).length()).toBeGreaterThan(first.length());
  for (let t = 1300; t < 7300; t += 600) {
    const start = at(t);
    filter.set(target, t);
    const end = at(t + 600);
    expect(start.distanceTo(end)).toBeLessThanOrEqual(12);
    expect(end.length()).toBeLessThanOrEqual(36.000001);
  }
  expect(at(8000).length()).toBeCloseTo(36);
});
