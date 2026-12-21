import { expect, it } from "vitest";
import { indicesIn, median, medianColor } from "./cloud-sample";

const cloud = {
  positionsMm: new Float32Array([0, 0, 0, 10, 5, 5, 20, 9, 9, 30, 9, 9]),
  rgb: new Uint8Array([10, 20, 30, 20, 30, 40, 30, 40, 50, 250, 250, 250]),
};

it("takes the median of unsorted values and returns NaN when empty", () => {
  expect(median([5, 1, 3])).toBe(3);
  expect(median([])).toBeNaN();
});

it("lists the points inside a region", () => {
  expect(indicesIn(cloud, (x) => x >= 10 && x <= 20)).toEqual([1, 2]);
  expect(indicesIn(cloud, () => false)).toEqual([]);
});

it("packs the median colour and needs enough points", () => {
  expect(medianColor(cloud, [0, 1, 2], 3)).toBe((20 << 16) + (30 << 8) + 40);
  expect(medianColor(cloud, [0, 1, 2])).toBeUndefined();
});
