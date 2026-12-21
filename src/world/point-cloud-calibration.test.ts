import { expect, it } from "vitest";
import { backProject, nominal, project } from "./camera";
import {
  pointCloud,
  relaxedErrorMm,
  strictErrorMm,
  weightedMedian,
} from "./point-cloud";

const width = 259;
const height = 147;
const camera = nominal(width, height);
const middle = Math.floor((width * height) / 2);

function scene(shift: (i: number, depth: number) => number = () => 0) {
  const inverse = new Float32Array(width * height);
  for (let i = 0; i < inverse.length; i++) {
    const uv = { x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 };
    const raised = i === middle ? 40 : 0;
    const depth = project(camera, backProject(camera, uv, raised)).depth;
    inverse[i] = 1320 / (depth + shift(i, depth)) - 0.7;
  }
  return {
    width,
    height,
    inverse,
    rgba: new Uint8ClampedArray(4 * width * height),
  };
}

const heightAtMiddle = (frame: ReturnType<typeof scene>) =>
  pointCloud(camera, frame)?.heightAt({ x: 0.5, y: 0.5 });

it("exposes a strict threshold below the relaxed one", () => {
  expect(strictErrorMm).toBe(15);
  expect(relaxedErrorMm).toBeCloseTo(57);
});

it("follows the heavier samples in a weighted median", () => {
  const items = [
    { value: 1, weight: 0.1 },
    { value: 2, weight: 0.1 },
    { value: 9, weight: 1 },
  ];
  expect(weightedMedian(items)).toBe(9);
  expect(weightedMedian(items.map((p) => ({ ...p, weight: 1 })))).toBe(2);
  expect(weightedMedian([])).toBeNaN();
});

it("calibrates a clean frame under the strict threshold", () => {
  expect(heightAtMiddle(scene())).toBeCloseTo(40, 0);
});

it("keeps a noisy frame by dropping outliers before the strict check", () => {
  const noisy = scene((i, depth) =>
    i === middle || i % 5 < 2 ? 0 : (i % 2 ? 1 : -1) * 0.06 * depth,
  );
  expect(heightAtMiddle(noisy)).toBeCloseTo(40, -1);
});

it("accepts a frame with moderate overall noise through the relaxed fallback", () => {
  const noisy = scene((i, depth) =>
    i === middle ? 0 : (i % 2 ? 1 : -1) * 0.06 * depth,
  );
  expect(pointCloud(camera, noisy)).toBeDefined();
});

it("rejects a frame whose error exceeds the relaxed threshold", () => {
  const broken = scene((i, depth) =>
    i === middle ? 0 : ((i % 3) - 1) * 3 * depth,
  );
  expect(pointCloud(camera, broken)).toBeUndefined();
});

const whole = { left: 0, top: 0, width, height };
const previous = (value: number) => value * 7;

it("recalibrates the affine depth on every crop", () => {
  const cloud = pointCloud(camera, scene(), undefined, {
    rect: whole,
    depthOf: previous,
  });
  expect(cloud?.depthOf).not.toBe(previous);
  expect(cloud?.heightAt({ x: 0.5, y: 0.5 })).toBeCloseTo(40, 0);
});

it("reuses the previous depth when a crop holds too few anchors", () => {
  const rect = { left: 0, top: 0, width: 4, height: 4 };
  const cloud = pointCloud(camera, scene(), undefined, {
    rect,
    depthOf: previous,
  });
  expect(cloud?.depthOf).toBe(previous);
});
