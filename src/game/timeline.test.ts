import { describe, expect, it } from "vitest";
import {
  MAX_SPEED_PERCENT,
  MIN_SPEED_PERCENT,
  beatsToMs,
  msToBeats,
} from "./timeline";

describe("beatsToMs", () => {
  it("converts at 100 % speed", () => {
    expect(beatsToMs(1, 120, 100)).toBe(500);
    expect(beatsToMs(4, 60, 100)).toBe(4000);
    expect(beatsToMs(0, 90, 100)).toBe(0);
  });

  it("converts at 60 % speed", () => {
    expect(beatsToMs(1, 120, 60)).toBeCloseTo(833.3333, 3);
    expect(beatsToMs(3, 100, 60)).toBe(3000);
  });

  it("clamps the speed to 25-100 %", () => {
    expect(beatsToMs(1, 60, 200)).toBe(1000);
    expect(beatsToMs(1, 60, 5)).toBe(4000);
    expect(MIN_SPEED_PERCENT).toBe(25);
    expect(MAX_SPEED_PERCENT).toBe(100);
  });
});

describe("msToBeats", () => {
  it("is the inverse of beatsToMs", () => {
    expect(msToBeats(beatsToMs(2.5, 96, 60), 96, 60)).toBeCloseTo(2.5, 10);
    expect(msToBeats(500, 120, 100)).toBe(1);
  });
});
