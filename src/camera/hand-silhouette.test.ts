import { expect, it } from "vitest";
import {
  clean,
  coverage,
  foregroundRatio,
  rawMask,
  silhouette,
  supported,
  usable,
  valueAt,
} from "./hand-silhouette";
import type { Mask, Pixels } from "./pixels";
import type { TrackedHand } from "./types";

const W = 20;
const H = 16;

function frame(paint: (x: number, y: number) => number[]): Pixels {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const [r = 0, g = 0, b = 0] = paint(x, y);
      rgba.set([r, g, b, 255], (y * W + x) * 4);
    }
  return { width: W, height: H, rgba };
}

const empty = frame(() => [220, 220, 220]);
const hand = frame((x, y) =>
  x >= 6 && x < 14 && y >= 4 && y < 12 ? [180, 120, 100] : [220, 220, 220],
);
const mask = (rows: string[]): Mask => ({
  width: rows[0]?.length ?? 0,
  height: rows.length,
  data: Uint8Array.from(
    rows.flatMap((row) => row.split("").map((c) => (c === "#" ? 1 : 0))),
  ),
});

const tracked = (points: { x: number; y: number }[]): TrackedHand => ({
  side: "R",
  score: 0.9,
  tips: points,
  image: points.map((p) => ({ ...p, z: 0 })),
});

it("marks pixels that differ from the empty keyboard", () => {
  const found = rawMask(hand, empty);
  expect(found && valueAt(found, 8, 6)).toBe(1);
  expect(found && valueAt(found, 1, 1)).toBe(0);
});

it("detects a chroma change at equal luminance", () => {
  const tinted = frame(() => [255, 190, 134]);
  const grey = frame(() => [190, 190, 190]);
  expect(foregroundRatio(rawMask(tinted, grey) ?? mask(["."]))).toBe(1);
});

it("refuses frames of different sizes", () => {
  const small: Pixels = { width: 2, height: 2, rgba: new Uint8Array(16) };
  expect(rawMask(small, empty)).toBeUndefined();
  expect(silhouette(small, empty)).toBeUndefined();
});

it("reads outside the mask as background", () => {
  const m = mask(["##", "##"]);
  expect(valueAt(m, -1, 0)).toBe(0);
  expect(valueAt(m, 0, -1)).toBe(0);
  expect(valueAt(m, 2, 0)).toBe(0);
  expect(valueAt(m, 0, 2)).toBe(0);
  expect(valueAt(m, 1, 1)).toBe(1);
});

it("removes isolated noise and fills small holes", () => {
  const rows = Array.from({ length: 16 }, (_, y) =>
    Array.from({ length: 16 }, (_, x) => {
      if (x === 0 && y === 15) return "#";
      const inside = x >= 2 && x <= 13 && y >= 2 && y <= 13;
      return inside && !(x === 7 && y === 7) ? "#" : ".";
    }).join(""),
  );
  const result = clean(mask(rows));
  expect(valueAt(result, 0, 15)).toBe(0);
  expect(valueAt(result, 7, 7)).toBe(1);
  expect(valueAt(result, 9, 9)).toBe(1);
});

it("builds a clean silhouette of the hand", () => {
  const found = silhouette(hand, empty);
  expect(found && valueAt(found, 9, 7)).toBe(1);
  expect(found && valueAt(found, 0, 0)).toBe(0);
});

it("measures the foreground and rejects global changes", () => {
  expect(foregroundRatio(mask(["##", ".."]))).toBe(0.5);
  expect(usable(mask(["#.", ".."]))).toBe(true);
  expect(usable(mask(["##", "##"]))).toBe(false);
  expect(usable(undefined)).toBe(false);
});

it("counts landmarks inside the foreground", () => {
  const m = mask(["##..", "##..", "....", "...."]);
  expect(coverage(m, [])).toBe(0);
  expect(
    coverage(m, [
      { x: 0.1, y: 0.1 },
      { x: 0.9, y: 0.9 },
    ]),
  ).toBe(0.5);
});

it("supports a hand only with enough covered landmarks", () => {
  const m = mask(["##..", "##..", "....", "...."]);
  expect(supported(m, tracked([{ x: 0.1, y: 0.1 }]))).toBe(true);
  expect(supported(m, tracked([{ x: 0.9, y: 0.9 }]))).toBe(false);
  const bare: TrackedHand = { side: "L", score: 1, tips: [{ x: 0.1, y: 0.1 }] };
  expect(supported(m, bare)).toBe(true);
});
