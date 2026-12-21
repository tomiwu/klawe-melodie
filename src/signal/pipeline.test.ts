import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import { detector } from "../tracking/detection";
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

it("keeps the key down without pinning a finger after the camera loses the hand", () => {
  const detect = detector({ mirrored: false, offsetMs: 0 });
  const pipeline = handPipeline();
  const camera = (seq: number, atMs: number, elapsed: number) =>
    detect({
      kind: "camera",
      seq,
      receivedMs: atMs,
      frame: fixtureFrame(atMs, elapsed),
      estimatedTime: false,
    });
  pipeline.update(camera(1, 0, 3000), 0);
  const note = detect({
    kind: "midi",
    seq: 2,
    receivedMs: 16,
    event: { t: 16, data: [144, 81, 90] },
  });
  const finger = { side: "R", finger: 3 } as const;
  expect(pipeline.update(note, 16).fusion.contact(finger)).toBeDefined();
  const lost = pipeline.update(camera(3, 32, 5000), 32);
  expect(lost.output?.hands).toHaveLength(2);
  expect(lost.output?.held).toMatchObject([
    { pitch: 81, chosen: null, contact: null },
  ]);
  expect(lost.fusion.contact(finger)).toBeUndefined();
  const back = pipeline.update(camera(4, 48, 3000), 48);
  expect(back.fusion.contact(finger)).toBeUndefined();
});
