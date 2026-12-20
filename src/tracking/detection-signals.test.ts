import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import type { HandFrame } from "../camera/types";
import { BASELINE_SIGNALS, type InputSignals } from "../signal/input-signals";
import { detector } from "./detection";
import { replay } from "./replay";
import type { ScorePrior } from "./score-prior";
import { alignment, type Input, type Output, type Session } from "./session";

function hand(z: number) {
  const image = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z }));
  const tips = [0, 1, 2, 3, 4].map((k) => ({ x: 0.3 + 0.1 * k, y: 0.5 }));
  return { side: "R" as const, score: 1, image, tips };
}
const camera = (
  atMs: number,
  frame: HandFrame = { atMs, hands: [] },
): Input => ({
  kind: "camera",
  frame,
  estimatedTime: false,
});
const strike = (atMs: number, z: number) =>
  camera(atMs, { atMs, hands: [hand(z)] });
const note = (pitch: number, t: number, velocity = 100): Input => ({
  kind: "midi",
  event: { t, data: [144, pitch, velocity] },
});

function run(
  inputs: Input[],
  signals: Partial<InputSignals>,
  prior?: ScorePrior,
) {
  const session: Session = {
    build: "test",
    model: "fixture",
    version: 1,
    mirrored: true,
    imageSize: [320, 240],
    offsetMs: 0,
    entries: inputs.map((e, i) => ({ ...e, seq: i + 1, receivedMs: 10 + i })),
  };
  const detect = detector({
    ...alignment(session),
    signals: () => ({ ...BASELINE_SIGNALS, ...signals }),
    prior: () => prior,
  });
  const outputs: Output[] = [];
  replay(
    session,
    (e) => outputs.push(detect(e)),
    () => undefined,
  ).advance(Infinity);
  return outputs;
}

const firstScore = (outputs: Output[]) =>
  outputs.at(-1)?.held[0]?.ranked[0]?.score ?? Number.NaN;

it("records the MIDI velocity on the decision", () => {
  const outputs = run([strike(10, 0), note(60, 30, 77)], {});
  expect(outputs.at(-1)?.held[0]?.velocity).toBe(77);
});

it("adds the onset descent bonus only when midiPhysics is on", () => {
  const inputs = [strike(10, -0.05), strike(20, 0), note(60, 30)];
  const off = firstScore(run(inputs, {}));
  const on = firstScore(run(inputs, { midiPhysics: true }));
  expect(on - off).toBeCloseTo((0.12 * 100) / 127, 4);
});

it("adds no bonus for a rising finger or a late onset", () => {
  const rising = [strike(10, 0), strike(20, -0.05), note(60, 30)];
  expect(firstScore(run(rising, { midiPhysics: true }))).toBe(
    firstScore(run(rising, {})),
  );
  const late = [strike(10, -0.05), strike(20, 0), note(60, 110)];
  expect(firstScore(run(late, { midiPhysics: true }))).toBe(
    firstScore(run(late, {})),
  );
});

it("keeps the same ten contacts with anatomicalSpan on and off", () => {
  const chord = [62, 64, 65, 67, 69, 77, 79, 81, 83, 84];
  const inputs = [
    camera(0, fixtureFrame(0, 3000)),
    ...chord.map((n) => note(n, 10)),
  ];
  const off = run(inputs, {});
  const on = run(inputs, { anatomicalSpan: true });
  const fingers = (outputs: Output[]) =>
    outputs.at(-1)?.held.map((d) => d.chosen?.finger);
  expect(fingers(on)).toEqual([5, 4, 3, 2, 1, 1, 2, 3, 4, 5]);
  expect(fingers(on)).toEqual(fingers(off));
});

it("reports only the new note when the chord keeps its fingers", () => {
  const inputs = [camera(0, fixtureFrame(0, 3000)), note(65, 10), note(67, 20)];
  const outputs = run(inputs, { anatomicalSpan: true });
  expect(outputs.at(-1)?.changes.map((d) => d.pitch)).toEqual([67]);
  expect(outputs.at(-1)?.held.map((d) => d.chosen?.finger)).toEqual([3, 2]);
});

const prior: ScorePrior = [{ pitch: 60, side: "R", finger: 1 }];

it("never turns a missing, stale or out of range note into a match", () => {
  const cases: [Input[], string][] = [
    [[note(60, 30)], "missing"],
    [[camera(10), note(60, 30)], "missing"],
    [[strike(10, 0), note(60, 400)], "stale"],
    [[strike(10, 0), note(60, 30)], "range"],
  ];
  for (const [inputs, reason] of cases) {
    const off = run(inputs, {}).at(-1)?.held[0];
    const on = run(inputs, { scorePrior: true }, prior).at(-1)?.held[0];
    expect(on).toMatchObject({ reason, chosen: null, contact: null });
    expect(on?.reason).toBe(off?.reason);
  }
});

it("gives the same decisions with the prior on or off for a real camera match", () => {
  const inputs = [camera(0, fixtureFrame(0, 3000)), note(81, 10)];
  const expected: ScorePrior = [{ pitch: 81, side: "L", finger: 1 }];
  const off = run(inputs, {}).at(-1)?.held[0];
  const on = run(inputs, { scorePrior: true }, expected).at(-1)?.held[0];
  expect(on?.chosen).toEqual(off?.chosen);
  expect(on?.contact).toEqual(off?.contact);
  expect(on?.reason).toBe("matched");
});

it("uses baseline behaviour when no signals are given", () => {
  const session: Session = {
    build: "test",
    model: "fixture",
    version: 1,
    mirrored: true,
    imageSize: [320, 240],
    offsetMs: 0,
    entries: [],
  };
  const detect = detector(alignment(session));
  const out = detect({
    kind: "midi",
    event: { t: 1, data: [144, 60, 90] },
    seq: 1,
    receivedMs: 1,
  });
  expect(out.held[0]).toMatchObject({ reason: "missing", chosen: null });
});
