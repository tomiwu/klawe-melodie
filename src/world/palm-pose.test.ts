import { expect, it } from "vitest";
import type { TrackedHand } from "../camera/types";
import { defaultProportions } from "../tracking/anatomical-span";
import { nominal, project } from "./camera";
import { toWorld } from "./keys";
import { lift } from "./lift";
import { palmPose } from "./palm-pose";

const camera = nominal();

function observed(y: number): TrackedHand {
  const points = Array.from({ length: 21 }, () => ({ x: 0, y, z: 0 }));
  points[5] = { x: -34, y, z: -90 };
  points[17] = { x: 34, y, z: -90 };
  points[9] = { x: 0, y, z: -100 };
  points[4] = { x: 11.4, y, z: -25 };
  const image = points.map((point) => {
    const p = project(camera, point);
    return { x: p.x / camera.width, y: p.y / camera.height, z: 0 };
  });
  const world = points.map((point) => ({
    x: 0,
    y: 0,
    z: project(camera, point).depth / 1000,
  }));
  return {
    score: 1,
    side: "R",
    image,
    world,
    tips: image.filter((_, i) => i > 0 && i % 4 === 0),
  };
}

it.each([20, 60])("preserves a whole hand lift to %i mm", (height) => {
  const hand = lift(camera, observed(height), undefined, defaultProportions);
  for (const joint of hand.joints) expect(toWorld(joint).y).toBeCloseTo(height);
  expect(hand.tips[0]?.under).not.toBeNull();
});

it("falls back when the palm does not constrain depth", () => {
  const hand = observed(20);
  const solve = (data: TrackedHand) =>
    palmPose(camera, data, defaultProportions);
  expect(solve({ ...hand, image: [] })).toBeUndefined();
  expect(solve({ ...hand, world: [] })).toBeUndefined();
  expect(solve(observed(-80))).toBeUndefined();
  expect(solve(observed(380))).toBeUndefined();
  const flat = {
    ...hand,
    image: hand.image?.map(() => ({ x: 0.5, y: 0.5, z: 0 })),
  };
  expect(solve(flat)).toBeUndefined();
  expect(lift(camera, flat, undefined, defaultProportions)).toEqual(
    lift(camera, flat),
  );
});
