import { describe, expect, it } from "vitest";
import { createPacer, MAX_INTERVAL_MS, TARGET_INTERVAL_MS } from "./pacer";

function feed(pacer: ReturnType<typeof createPacer>, ms: number, n: number) {
  for (let i = 0; i < n; i += 1) pacer.record(ms);
  return pacer.interval();
}

describe("createPacer", () => {
  it("starts at about 10 frames per second", () => {
    expect(createPacer().interval()).toBe(TARGET_INTERVAL_MS);
    expect(TARGET_INTERVAL_MS).toBe(100);
  });

  it("keeps the rate on a fast device", () => {
    expect(feed(createPacer(), 20, 30)).toBe(TARGET_INTERVAL_MS);
  });

  it("lowers the rate on a slow device", () => {
    const interval = feed(createPacer(), 120, 30);
    expect(interval).toBeGreaterThan(TARGET_INTERVAL_MS);
    expect(interval).toBeLessThanOrEqual(240);
  });

  it("never goes below the lowest rate", () => {
    expect(feed(createPacer(), 5000, 30)).toBe(MAX_INTERVAL_MS);
  });

  it("goes back to the target when the device is fast again", () => {
    const pacer = createPacer();
    feed(pacer, 200, 20);
    expect(feed(pacer, 10, 60)).toBe(TARGET_INTERVAL_MS);
  });

  it("ignores a bad measurement", () => {
    const pacer = createPacer();
    pacer.record(Number.NaN);
    pacer.record(-5);
    expect(pacer.interval()).toBe(TARGET_INTERVAL_MS);
  });
});
