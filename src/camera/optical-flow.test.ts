import { expect, it } from "vitest";
import {
  MAX_BRIDGE,
  flowTracker,
  halve,
  pyramid,
  refine,
  sample,
  shifted,
  toGray,
  trackPoints,
} from "./optical-flow";
import type { Pixels } from "./pixels";
import type { TrackedHand } from "./types";

const W = 64;
const H = 48;

function blob(cx: number, cy: number): Pixels {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = 20 + 220 * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 60);
      rgba.set([v, v, v, 255], (y * W + x) * 4);
    }
  return { width: W, height: H, rgba };
}

const flat: Pixels = {
  width: W,
  height: H,
  rgba: new Uint8ClampedArray(W * H * 4).fill(90),
};

function hand(side: "L" | "R", cx: number, cy: number): TrackedHand {
  const image = Array.from({ length: 21 }, (_, i) => ({
    x: (cx + (i % 3) - 1) / W,
    y: (cy + Math.floor(i / 7) - 1) / H,
    z: 0,
  }));
  return {
    side,
    score: 0.9,
    image,
    tips: [4, 8, 12, 16, 20].map((i) => ({
      x: image[i]?.x ?? 0,
      y: image[i]?.y ?? 0,
    })),
  };
}

it("converts to gray and halves with a box filter", () => {
  const gray = toGray(flat);
  expect(gray.data[0]).toBeCloseTo(90, 3);
  const half = halve(gray);
  expect([half.width, half.height]).toEqual([32, 24]);
  expect(half.data[0]).toBeCloseTo(90, 3);
  expect(
    halve({ width: 1, height: 1, data: new Float32Array([5]) }).data[0],
  ).toBe(5);
});

it("samples with bilinear interpolation and clamps at the edge", () => {
  const gray = {
    width: 2,
    height: 2,
    data: Float32Array.from([0, 10, 20, 30]),
  };
  expect(sample(gray, 0.5, 0.5)).toBe(15);
  expect(sample(gray, -3, -3)).toBe(0);
  expect(sample(gray, 9, 9)).toBe(30);
});

it("recovers a small translation with refinement", () => {
  const before = toGray(blob(30, 24));
  const after = toGray(blob(32, 24));
  const shift = refine(before, after, { x: 31, y: 24 }, { x: 0, y: 0 });
  expect(shift?.x).toBeGreaterThan(1.3);
  expect(shift?.x).toBeLessThan(2.7);
});

it("fails on a textureless patch", () => {
  const gray = toGray(flat);
  expect(refine(gray, gray, { x: 30, y: 20 }, { x: 0, y: 0 })).toBeUndefined();
});

it("tracks a larger move through the pyramid", () => {
  const before = pyramid(toGray(blob(26, 24)));
  const after = pyramid(toGray(blob(31, 24)));
  const [move] = trackPoints(before, after, [{ x: 28 / W, y: 24 / H }]);
  expect((move?.x ?? 0) * W).toBeGreaterThan(3.5);
  expect((move?.x ?? 0) * W).toBeLessThan(6.5);
});

it("gives no move for a textureless or runaway point", () => {
  const still = pyramid(toGray(flat));
  expect(trackPoints(still, still, [{ x: 0.5, y: 0.5 }])[0]).toBeUndefined();
  const before = pyramid(toGray(blob(10, 24)));
  const after = pyramid(toGray(blob(54, 24)));
  expect(trackPoints(before, after, [{ x: 0.2, y: 0.5 }])[0]).toBeUndefined();
});

it("shifts a hand by its flow and fills gaps with the mean", () => {
  const base = hand("R", 30, 24);
  const move = base.image?.map((_, i) =>
    i === 3 ? undefined : { x: 0.01, y: 0 },
  );
  const result = shifted(base, move ?? []);
  expect(result?.image?.[0]?.x).toBeCloseTo((base.image?.[0]?.x ?? 0) + 0.01);
  expect(result?.image?.[3]?.x).toBeCloseTo((base.image?.[3]?.x ?? 0) + 0.01);
  expect(result?.tips[0]?.x).toBeCloseTo((base.tips[0]?.x ?? 0) + 0.01);
});

it("does not shift a hand without enough flow or landmarks", () => {
  const base = hand("R", 30, 24);
  expect(shifted(base, [])).toBeUndefined();
  expect(shifted(base, base.image?.map(() => undefined) ?? [])).toBeUndefined();
  expect(shifted({ ...base, image: undefined }, [])).toBeUndefined();
});

it("adds a velocity to a tracked hand", () => {
  const tracker = flowTracker();
  const h = hand("R", 30, 24);
  tracker.update(blob(30, 24), [h]);
  const [out] = tracker.update(blob(31, 24), [hand("R", 31, 24)]);
  expect(out?.cue?.velocity).toHaveLength(21);
  expect(out?.cue?.velocity?.[0]?.x ?? 0).toBeGreaterThan(0);
});

it("bridges a dropped hand for two frames only", () => {
  const tracker = flowTracker();
  tracker.update(blob(30, 24), [hand("R", 30, 24)]);
  const first = tracker.update(blob(31, 24), []);
  const second = tracker.update(blob(32, 24), []);
  const third = tracker.update(blob(33, 24), []);
  expect(MAX_BRIDGE).toBe(2);
  expect(first).toHaveLength(1);
  expect(second).toHaveLength(1);
  expect(third).toHaveLength(0);
  expect(first[0]?.image?.[0]?.x ?? 0).toBeGreaterThan(30 / W);
});

it("never makes a hand from nothing", () => {
  const tracker = flowTracker();
  expect(tracker.update(blob(30, 24), [])).toEqual([]);
  expect(tracker.update(blob(31, 24), [])).toEqual([]);
});

it("drops a bridge when the flow is lost and when reset", () => {
  const tracker = flowTracker();
  tracker.update(flat, [hand("R", 30, 24)]);
  expect(tracker.update(flat, [])).toHaveLength(0);
  tracker.update(blob(30, 24), [hand("R", 30, 24)]);
  tracker.reset();
  expect(tracker.update(blob(31, 24), [])).toHaveLength(0);
});

it("keeps other sides separate while one is bridged", () => {
  const tracker = flowTracker();
  tracker.update(blob(30, 24), [hand("R", 30, 24), hand("L", 30, 24)]);
  const out = tracker.update(blob(31, 24), [hand("L", 31, 24)]);
  expect(out.map((h) => h.side)).toEqual(["L", "R"]);
});
