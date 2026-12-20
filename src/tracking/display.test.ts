import { expect, it } from "vitest";
import { defaults, presentation } from "./display";
import { detector } from "./detection";
import { fixtureFrame } from "../camera/fixture";

function inputs() {
  const run = detector({ mirrored: false, offsetMs: 0 });
  const camera = (seq: number) =>
    run({
      kind: "camera",
      seq,
      receivedMs: seq,
      frame: fixtureFrame(seq, 3000),
      estimatedTime: false,
    });
  return { run, camera };
}

it("uses future samples only after the selected number of camera frames", () => {
  const { run, camera } = inputs();
  const display = presentation();
  display.push(camera(1), true);
  const tap = run({
    kind: "midi",
    seq: 2,
    receivedMs: 2,
    event: { t: 2, data: [144, 81, 90] },
  });
  display.push(tap, false);
  expect(display.read(defaults)?.t).toBe(2);
  const delayed = { ...defaults, latency: 2 as const };
  expect(display.read(delayed)).toMatchObject({ hands: [], held: tap.held });
  display.push(camera(3), true);
  expect(display.read({ ...defaults, latency: 1 })?.t).toBe(2);
  expect(display.read(delayed)?.hands).toEqual([]);
  display.push(camera(4), true);
  expect(display.read(delayed)?.t).toBe(2);
  expect(display.read(delayed)?.hands).toHaveLength(2);
  display.push(camera(5), true);
  expect(display.read(delayed)?.t).toBe(3);
  display.clear();
  expect(display.read(defaults)).toBeUndefined();
});

it("shows and releases an unmatched key without waiting for another frame", () => {
  const { run, camera } = inputs();
  const display = presentation();
  for (const seq of [1, 2, 3]) display.push(camera(seq), true);
  const controls = { ...defaults, latency: 2 as const };
  const note = (seq: number, velocity: number) =>
    run({
      kind: "midi",
      seq,
      receivedMs: seq,
      event: { t: seq, data: [144, 72, velocity] },
    });
  display.push(note(4, 90), false);
  const down = display.read(controls);
  expect(down?.t).toBe(1);
  expect(down?.held).toMatchObject([
    { pitch: 72, chosen: null, contact: null },
  ]);
  expect(down?.changes).toEqual(down?.held);
  display.push(note(5, 0), false);
  expect(display.read(controls)?.held).toEqual([]);
});

it("hides a weak finger without changing the pitch or the source decision", () => {
  const { run, camera } = inputs();
  const display = presentation();
  const frame = camera(6);
  const tap = run({
    kind: "midi",
    seq: 7,
    receivedMs: 7,
    event: { t: 7, data: [144, 81, 90] },
  });
  const choice = tap.held[0]?.ranked[0];
  if (!choice) throw new Error("Missing match");
  choice.score = 0.5;
  display.push(frame, true);
  display.push(tap, false);
  expect(display.read({ ...defaults, threshold: 0.51 })?.held[0]).toMatchObject(
    { pitch: 81, chosen: null, contact: null, reason: "confidence" },
  );
  expect(
    display.read({ ...defaults, threshold: 0.5 })?.held[0]?.chosen?.finger,
  ).toBe(3);
});
