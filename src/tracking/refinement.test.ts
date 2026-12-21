import { expect, it } from "vitest";
import type { Point } from "../camera/types";
import { keyPoint } from "../camera/mapping";
import { detector } from "./detection";
import { replay } from "./replay";
import { alignment, type Input, type Output, type Session } from "./session";

const tip = (x: number, y = 0.84) => ({ x: x / 15, y });
const camera = (tips: Point[], atMs = 5): Input => ({
  kind: "camera",
  estimatedTime: false,
  frame: { atMs, hands: [{ side: "R", score: 1, tips }] },
});
const midi = (pitch: number, velocity = 90, t = 15): Input => ({
  kind: "midi",
  event: { t, data: [144, pitch, velocity] },
});
const press = (pitch: number, x: number) => [
  camera([tip(-2), tip(x)]),
  midi(pitch),
  midi(pitch, 0),
];
const setup = [...press(60, 0.75), ...press(84, 14.75), ...press(72, 7.5)];

function run(inputs: Input[]) {
  const session: Session = {
    version: 1,
    model: "test",
    build: "test",
    mirrored: true,
    imageSize: [320, 240],
    offsetMs: 10,
    entries: inputs.map((input, i) => ({
      ...input,
      seq: i + 1,
      receivedMs: 20 + i,
    })),
  };
  const update = detector(alignment(session));
  const outputs: Output[] = [];
  replay(
    session,
    (e) => {
      outputs.push(update(e));
    },
    () => undefined,
  ).advance(Infinity);
  return outputs;
}

it("reduces a deliberate quarter-key calibration error across both octaves and replays every update", () => {
  const sequence = [62, 65, 69, 74, 77, 81, 83];
  const xs = [1.5, 3.5, 5.5, 8.5, 10.5, 12.5, 13.5];
  const inputs = [
    ...setup,
    ...Array.from({ length: 56 }, (_, i) =>
      press(Number(sequence[i % 7]), Number(xs[i % 7])),
    ).flat(),
  ];
  const outputs = run(inputs);
  const initial = outputs[5]?.calibration;
  const final = outputs.at(-1)?.calibration;
  if (!initial || !final) throw new Error("Missing calibration");
  for (const [pitch, x] of [
    [64, 2.5],
    [72, 7.5],
    [79, 11.5],
  ] as const) {
    expect(keyPoint(initial, pitch).x * 15 - x).toBeCloseTo(0.25);
    expect(Math.abs(keyPoint(final, pitch).x * 15 - x)).toBeLessThan(0.06);
  }
  const updates = outputs.flatMap((o) => o.refinement ?? []);
  expect(updates).toHaveLength(57);
  expect(updates.at(-1)?.count).toBe(57);
  expect(run(inputs)).toEqual(outputs);
});

it("ignores a matched outlier, bounds a smaller error and does not learn from releases or stale frames", () => {
  const outputs = run([
    ...setup,
    ...press(65, 4.55),
    ...press(65, 4.25),
    camera([tip(3.5)], 300),
    midi(65, 90, 500),
  ]);
  const baseline = outputs[8]?.calibration;
  expect(outputs[10]?.changes[0]?.reason).toBe("matched");
  expect(outputs[10]?.refinement).toBeUndefined();
  expect(outputs[10]?.calibration).toEqual(baseline);
  const correction = outputs[13]?.refinement;
  if (!correction) throw new Error("Missing correction");
  expect(Math.abs(correction.after - correction.before)).toBeLessThanOrEqual(
    0.061,
  );
  expect(outputs[14]?.refinement).toBeUndefined();
  expect(outputs.at(-1)?.changes[0]?.reason).toBe("stale");
  expect(outputs.at(-1)?.calibration).toEqual(outputs[13]?.calibration);
});

it("uses the assigned finger in the closest offset frame, not the latest frame", () => {
  const aligned = tip(4.5);
  const outputs = run([
    ...setup,
    camera([tip(1), tip(2), aligned]),
    camera([tip(7)], 70),
    midi(67),
  ]);
  const result = outputs.at(-1);
  expect(result?.changes[0]?.frameMs).toBe(15);
  expect(result?.refinement).toMatchObject({
    side: "R",
    finger: 3,
    point: aligned,
    pitch: 67,
    targetX: 4.5,
  });
});

it("moves a black-key contact toward its front edge without pulling an interior tip to a fixed depth", () => {
  const play = (y: number) =>
    run([camera([tip(1, y)]), midi(61)]).map((o) =>
      Number(o.hands[0]?.tips[0]?.measured.z),
    );
  const [before, after] = play(0.86);
  expect(after).toBeLessThan(Number(before));
  expect(after).toBeGreaterThan(0.59);
  const [inside, held] = play(0.98);
  expect(held).toBeCloseTo(Number(inside), 8);
});

it("adapts only the hand that holds a known span and preserves the estimate after release", () => {
  const tips = [tip(3.7), tip(4.6), tip(5.5), tip(6.4), tip(7.3)];
  const both: Input = {
    kind: "camera",
    estimatedTime: false,
    frame: {
      atMs: 5,
      hands: [
        { side: "L", score: 1, tips: [tip(1.5)] },
        { side: "R", score: 1, tips },
      ],
    },
  };
  const outputs = run([both, midi(65), midi(72), midi(72, 0), both]);
  expect(outputs[1]?.hands[1]?.scale).toBe(4);
  expect(outputs.at(-1)?.hands[0]?.scale).toBe(4);
  const hand = outputs[2]?.hands[1];
  expect(hand?.scale).toBeGreaterThan(4);
  expect(outputs.at(-1)?.hands[1]?.scale).toBe(hand?.scale);
  expect(outputs[2]?.refinement?.scale).toBe(hand?.scale);
});
