import { describe, expect, it } from "vitest";
import { SHAKE_MS, shakeOffset } from "./shake";

describe("shakeOffset", () => {
  it("lasts 200 ms", () => {
    expect(SHAKE_MS).toBe(200);
  });

  it("is zero at the start and after 200 ms", () => {
    expect(shakeOffset(0)).toBe(0);
    expect(shakeOffset(SHAKE_MS)).toBe(0);
    expect(shakeOffset(5000)).toBe(0);
  });

  it("is zero before the start", () => {
    expect(shakeOffset(-10)).toBe(0);
  });

  it("moves the block to both sides during the shake", () => {
    const offsets = Array.from({ length: 20 }, (_, index) =>
      shakeOffset(index * 10),
    );
    expect(Math.max(...offsets)).toBeGreaterThan(2);
    expect(Math.min(...offsets)).toBeLessThan(-2);
  });
});
