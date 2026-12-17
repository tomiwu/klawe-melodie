import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { toHandFrame, type RawResult } from "./landmarks";
import { fixtureFrame } from "./fixture";

it("preserves all joints in mirrored image and world space", () => {
  const input = raw("raw-two-hands");
  const points = Array.from({ length: 21 }, () => ({
    x: 0.2,
    y: 0.3,
    z: -0.1,
  }));
  const hand = toHandFrame(
    { ...input, landmarks: [points], worldLandmarks: [points] },
    42,
  ).hands[0];
  expect(hand?.image).toHaveLength(21);
  expect(hand?.image?.[4]).toEqual({ x: 0.8, y: 0.3, z: -0.1 });
  expect(hand?.world?.[20]).toEqual({ x: -0.2, y: 0.3, z: -0.1 });
});

it("replays two hands, motion and loss on the source clock", () => {
  const frame = fixtureFrame(123, 0);
  expect(frame.hands[0]?.world).toHaveLength(21);
  expect(fixtureFrame(3123, 3000).hands[1]?.image?.[0]?.x).toBeGreaterThan(0.8);
  expect(fixtureFrame(5123, 5000).hands).toEqual([]);
});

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
