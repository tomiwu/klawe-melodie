import { expect, it } from "vitest";
import { fixtureFrame } from "../camera/fixture";
import type { HandFrame } from "../camera/types";
import { atRender, detector } from "./detection";
import { replay } from "./replay";
import { alignment, type Input, type Output, type Session } from "./session";

const camera = (frame: HandFrame): Input => ({
  kind: "camera",
  frame,
  estimatedTime: false,
});
const note = (pitch: number, t = 10, velocity = 90): Input => ({
  kind: "midi",
  event: { t, data: [144, pitch, velocity] },
});
function run(inputs: Input[], offsetMs = 0) {
  const session: Session = {
    build: "test",
    model: "fixture",
    version: 1,
    mirrored: true,
    imageSize: [320, 240],
    offsetMs,
    entries: inputs.map((e, i) => ({ ...e, seq: i + 1, receivedMs: 10 + i })),
  };
  const detect = detector(alignment(session));
  const outputs: Output[] = [];
  replay(
    session,
    (e) => outputs.push(detect(e)),
    () => undefined,
  ).advance(Infinity);
  return outputs;
}

it("matches ten distinct contacts and keeps the other hand on release", () => {
  const chord = [62, 64, 65, 67, 69, 77, 79, 81, 83, 84];
  const inputs = [
    camera(fixtureFrame(0, 3000)),
    ...chord.map((n) => note(n)),
    ...chord.slice(0, 5).map((n) => note(n, 20, 0)),
  ];
  const outputs = run(inputs);
  expect(run(inputs)).toEqual(outputs);
  expect(outputs[10]?.held.map((d) => d.chosen?.finger)).toEqual([
    5, 4, 3, 2, 1, 1, 2, 3, 4, 5,
  ]);
  expect(outputs.at(-1)?.held).toEqual(outputs[10]?.held.slice(5));
  expect(outputs[10]?.held[0]?.contact?.x).toBe(1.5);
  expect(outputs[10]?.held[0]?.contact?.y).toBeCloseTo(-0.338, 3);
});

function index(x: number, y = 0.84): Input {
  return camera({
    atMs: 10,
    hands: [
      {
        side: "R",
        score: 1,
        tips: [
          { x: 0.01, y },
          { x, y },
        ],
      },
    ],
  });
}
it("keeps the strike distinct from a contact loss after a long frame gap", () => {
  const outputs = run([
    camera(fixtureFrame(10, 3000)),
    note(65),
    camera(fixtureFrame(510, 3000)),
    note(65, 520, 0),
  ]);
  expect(outputs.flatMap((o) => o.changes)).toMatchObject([
    { onSeq: 2, chosen: { side: "L", finger: 3 } },
    { onSeq: 2, chosen: null, reason: "missing" },
    { onSeq: 2, chosen: null, reason: "missing" },
  ]);
});

it("keeps held pitches and valid contacts when a calibration key goes down", () => {
  const outputs = run([
    note(72),
    index(0.1),
    note(62),
    note(60),
    note(72, 11, 0),
  ]);
  expect(outputs[0]?.held).toMatchObject([
    { pitch: 72, chosen: null, contact: null, reason: "missing" },
  ]);
  expect(outputs[3]?.held).toMatchObject([
    { pitch: 72, chosen: null, contact: null },
    { pitch: 62, chosen: { side: "R", finger: 2 } },
    { pitch: 60, chosen: { side: "R", finger: 1 } },
  ]);
  expect(outputs[4]?.held).toEqual(outputs[3]?.held.slice(1));
});

it("detaches a moving or missing finger until a new strike", () => {
  const first = camera(fixtureFrame(10, 3000));
  for (const away of [
    camera(fixtureFrame(20, 0)),
    camera(fixtureFrame(20, 5000)),
    camera(fixtureFrame(600, 3000)),
  ]) {
    const outputs = run([
      first,
      note(81),
      away,
      first,
      note(81, 21, 0),
      note(81),
    ]);
    expect(outputs[1]?.held[0]?.chosen).toEqual({ side: "R", finger: 3 });
    expect(outputs[2]?.held[0]?.contact).toBeNull();
    expect(outputs[3]?.held[0]?.chosen).toBeNull();
    expect(outputs[4]?.held).toEqual([]);
    expect(outputs[5]?.held[0]?.chosen).toEqual({ side: "R", finger: 3 });
    expect(atRender(outputs[1], 510)?.held[0]?.contact).toBeNull();
  }
});

it("clears the previous calibration, buffered frames, held notes and map on reset", () => {
  const outputs = run([
    index(0.9),
    note(60),
    index(0.2),
    note(84),
    index(0.55),
    note(72),
    { kind: "reset", t: 16 },
    note(72),
    camera(fixtureFrame(18, 3000)),
    note(65, 18),
  ]);
  expect(outputs[5]?.calibration).not.toBeNull();
  expect(outputs[6]).toMatchObject({
    hands: [],
    held: [],
    calibration: null,
    lowAnchor: null,
    nextAnchor: 60,
  });
  expect(outputs[7]?.changes[0]?.reason).toBe("missing");
  expect(outputs[9]?.refinement?.count).toBe(1);
});
it("uses reversed anchors and a third check then lands on a black key", () => {
  const setup = [
    index(0.9),
    note(60),
    note(60, 10, 0),
    index(0.2),
    note(84),
    note(84, 10, 0),
  ];
  const result = run([
    ...setup,
    index(0.55),
    note(72),
    note(72, 10, 0),
    index(0.875, 0.99),
    note(61),
  ]).at(-1);
  expect(result?.calibration).not.toBeNull();
  expect(result?.hands[0]?.tips[1]?.under).toBe(61);
  expect(result?.held[0]?.chosen).toEqual({ side: "R", finger: 2 });
  expect(result?.held[0]?.contact?.x).toBeCloseTo(1);
  expect(result?.held[0]?.contact?.y).toBeCloseTo(0.282, 3);
  expect(run([...setup, index(0.6), note(72)]).at(-1)?.drift).toBe(true);
});

it("rejects missing, stale, distant and ambiguous inputs and applies offset", () => {
  const frame = camera(fixtureFrame(0, 3000));
  const last = (inputs: Input[], offset = 0) =>
    run(inputs, offset).at(-1)?.changes[0];
  expect(last([note(65)])?.reason).toBe("missing");
  expect(
    last([frame, camera({ atMs: 10, hands: [] }), note(65)])?.chosen,
  ).toBeNull();
  expect(last([frame, note(65, 259)])?.reason).toBe("stale");
  expect(last([frame, note(65, 259)], 10)?.chosen).toEqual({
    side: "L",
    finger: 3,
  });
  expect(last([frame, note(72)])?.reason).toBe("range");
  expect(last([index(0.01), note(60)])?.reason).toBe("ambiguous");
});

it("keeps a hand tracked and matches notes when capture latency exceeds 100 ms", () => {
  for (const latency of [105, 130]) {
    const detect = detector({ mirrored: true, offsetMs: 0 });
    const out = detect({
      kind: "camera",
      seq: 1,
      receivedMs: 1000 + latency,
      frame: fixtureFrame(1000, 3000),
      estimatedTime: false,
    });
    expect(out.hands.map((h) => h.state)).toEqual(["tracked", "tracked"]);
    const later = detect({
      kind: "midi",
      seq: 2,
      receivedMs: 1000 + latency + 20,
      event: { t: 1000 + latency, data: [144, 65, 90] },
    });
    expect(later.hands.map((h) => h.state)).toEqual(["tracked", "tracked"]);
    expect(later.changes[0]?.reason).not.toBe("stale");
    expect(later.changes[0]?.chosen).not.toBeNull();
  }
});

it("marks hands stale only after no detection arrived for the gap", () => {
  const detect = detector({ mirrored: true, offsetMs: 0 });
  const arrive = (receivedMs: number) =>
    detect({
      kind: "camera",
      seq: receivedMs,
      receivedMs,
      frame: fixtureFrame(receivedMs - 100, 3000),
      estimatedTime: false,
    });
  arrive(500);
  const idle = (receivedMs: number) =>
    detect({
      kind: "midi",
      seq: receivedMs,
      receivedMs,
      event: { t: receivedMs, data: [128, 65, 0] },
    });
  expect(idle(590).hands.map((h) => h.state)).toEqual(["tracked", "tracked"]);
  expect(idle(601).hands.map((h) => h.state)).toEqual(["stale", "stale"]);
});

it("hides a missing hand on the render clock and restores it without duplicates", () => {
  const detect = detector({ mirrored: false, offsetMs: 0 });
  const first = detect({
    kind: "camera",
    seq: 1,
    receivedMs: 1,
    frame: fixtureFrame(0, 3000),
    estimatedTime: false,
  });
  const empty = detect({
    kind: "camera",
    seq: 2,
    receivedMs: 100,
    frame: { atMs: 100, hands: [] },
    estimatedTime: false,
  });
  expect(atRender(empty, 499)?.hands.map((h) => h.state)).toEqual([
    "stale",
    "stale",
  ]);
  expect(
    atRender(empty, 500)?.hands.every(
      (h) => h.state === "lost" && !h.tips.length,
    ),
  ).toBe(true);
  expect(first.hands[0]?.state).toBe("tracked");
  const frame = fixtureFrame(720, 3000);
  const back = detect({
    kind: "camera",
    seq: 3,
    receivedMs: 740,
    frame: { ...frame, hands: frame.hands.concat(frame.hands) },
    estimatedTime: false,
  });
  expect(back.hands.map((h) => h.state)).toEqual(["tracked", "tracked"]);
});

it("coasts a hand that drops out while the other hand stays visible", () => {
  const detect = detector({ mirrored: true, offsetMs: 0 });
  const send = (seq: number, hands: HandFrame["hands"]) =>
    detect({
      kind: "camera",
      seq,
      receivedMs: seq * 40,
      frame: { atMs: seq * 40, hands },
      estimatedTime: false,
    });
  const both = fixtureFrame(0, 3000).hands;
  send(1, both);
  const [left, right] = both;
  const drop = send(2, right ? [right] : []);
  const stale = drop.hands.find((h) => h.side === left?.side);
  expect(stale?.state).toBe("stale");
  expect(stale?.tips).toHaveLength(5);
  expect(drop.hands.find((h) => h.side === right?.side)?.state).toBe("tracked");
  const late = send(14, right ? [right] : []);
  expect(late.hands.find((h) => h.side === left?.side)?.state).toBe("lost");
});

it("removes the slope of the key lines and the tilt of the edges", () => {
  const keyboard: Input = {
    kind: "keyboard",
    mirrored: false,
    t: 0,
    result: {
      found: true,
      top: 20,
      bottom: 200,
      width: 320,
      height: 240,
      tilt: 0,
      offset: 0,
      count: 2,
      unit: 20,
      groups: [2],
      angle: 0,
      mid: 110,
      guidance: "good",
      keys: [
        { x: 20, lean: 0.1, note: "" },
        { x: 280, lean: 0.1, note: "" },
      ],
      corners: [
        { x: 0, y: 10 },
        { x: 300, y: 30 },
        { x: 300, y: 210 },
        { x: 0, y: 190 },
      ],
    },
  };
  const result = run([keyboard, index(1 - 234 / 320, 150 / 240)]).at(-1);
  const point = result?.hands[0]?.tips[1]?.measured;
  expect(point?.x).toBeCloseTo(4.21875);
  expect(point?.z).toBeCloseTo(-1.1467);
});
