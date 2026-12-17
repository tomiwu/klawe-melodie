import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { toHandFrame, type RawResult } from "./landmarks";

function raw(name: string): RawResult {
  const url = new URL(
    `../../test/fixtures/camera/${name}.json`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(url, "utf8")) as RawResult;
}

describe("toHandFrame", () => {
  it("turns two raw hands into mirrored fingertips with swapped sides", () => {
    const frame = toHandFrame(raw("raw-two-hands"), 1234);
    expect(frame.atMs).toBe(1234);
    expect(frame.hands.map((hand) => hand.side)).toEqual(["R", "L"]);
    expect(frame.hands.map((hand) => hand.score)).toEqual([0.9, 0.8]);
    const [first] = frame.hands;
    expect(first?.tips).toHaveLength(5);
    expect(first?.tips[0]?.x).toBeCloseTo(0.7);
    expect(first?.tips[1]?.x).toBeCloseTo(0.6);
    expect(first?.tips[1]?.y).toBeCloseTo(0.4);
    expect(first?.tips[4]?.x).toBeCloseTo(0.3);
  });

  it("drops a hand with an unknown label or too few landmarks", () => {
    const frame = toHandFrame(raw("raw-broken-hands"), 0);
    expect(frame.hands).toEqual([]);
  });

  it("gives no hands for an empty result", () => {
    expect(toHandFrame({ landmarks: [], handedness: [] }, 5)).toEqual({
      atMs: 5,
      hands: [],
    });
  });
});
