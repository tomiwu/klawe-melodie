import { expect, it } from "vitest";
import type { Output } from "../tracking/session";
import { handPipeline } from "./pipeline";

const empty: Output = {
  t: 0,
  hands: [],
  held: [],
  changes: [],
  calibration: null,
  drift: false,
};

it("filters hands and builds the fusion for the same time", () => {
  const pipeline = handPipeline();
  const calm = pipeline.update(empty, 0);
  expect(calm.output?.hands).toEqual([]);
  expect(calm.visibility).toEqual({ L: 0, R: 0 });
  expect(calm.fusion.contact({ side: "R", finger: 1 })).toBeUndefined();
});

it("returns no output for no input and resets", () => {
  const pipeline = handPipeline();
  expect(pipeline.update(undefined, 0).output).toBeUndefined();
  pipeline.reset();
  expect(pipeline.update(empty, 16).output).toBeDefined();
});
