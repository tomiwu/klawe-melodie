import { expect, it } from "vitest";
import type { Detection } from "../camera/detect";
import { keyboardTransform, keyPoint } from "../camera/mapping";
import { detector } from "./detection";
import type { Input } from "./session";
import { measure, plane } from "./plane";

function pixel(x: number, z: number) {
  const w = 1 + 0.035 * x - 0.04 * z;
  return { x: (23 * x + 4 * z + 35) / w, y: (3 * x - 19 * z + 120) / w };
}

const mid = 115;
const notes = ["C#", "D#", "F#", "G#", "A#"];
const keys = [1, 2, 4, 5, 6, 8, 9, 11, 12, 13].map((x, i) => {
  const a = pixel(x, 3),
    b = pixel(x, -3);
  const lean = (b.x - a.x) / (b.y - a.y);
  return { x: a.x + (mid - a.y) * lean, lean, note: String(notes[i % 5]) };
});
const keyboard: Detection = {
  width: 320,
  height: 240,
  mid,
  keys,
  found: true,
  corners: [pixel(0, 3), pixel(15, 3), pixel(15, -3), pixel(0, -3)],
  top: 75,
  bottom: 155,
  tilt: 0,
  count: keys.length,
  groups: [2, 3, 2, 3],
  angle: 0,
  offset: 0,
  unit: 15,
  guidance: "good",
};

it("keeps the learned correction when another keyboard scan arrives", () => {
  const update = detector({ mirrored: true, offsetMs: 0 });
  let seq = 0;
  const send = (e: Input) => update({ ...e, seq: ++seq, receivedMs: seq });
  const scan = () =>
    send({ kind: "keyboard", t: seq, mirrored: true, result: keyboard });
  function tap(x: number, pitch: number) {
    const p = pixel(x, 1);
    const tips = [
      { x: 0, y: 0 },
      { x: p.x / 320, y: p.y / 240 },
    ];
    send({
      kind: "camera",
      estimatedTime: false,
      frame: { atMs: seq, hands: [{ side: "R", score: 1, tips }] },
    });
    const result = send({
      kind: "midi",
      event: { t: seq, data: [144, pitch, 90] },
    });
    send({ kind: "midi", event: { t: seq, data: [128, pitch, 0] } });
    return result;
  }
  scan();
  tap(0.7, 60);
  tap(14.7, 84);
  const check = tap(7.5, 72);
  expect(check.drift).toBe(false);
  expect(check.refinement?.before).toBeCloseTo(7.3);
  for (let i = 0; i < 15; i++) tap(7.5, 72);
  const after = scan().hands[0]?.tips[1]?.measured;
  expect(Math.abs(Number(after?.x) - 7.5)).toBeLessThan(0.04);
  expect(after?.z).toBeCloseTo(1, 1);
  expect(tap(7.5, 72).refinement?.count).toBe(17);
});

for (const reflected of [true, false]) {
  const image = (x: number, z: number) => {
    const p = pixel(x, z);
    return { x: reflected ? 1 - p.x / 320 : p.x / 320, y: p.y / 240 };
  };
  const anchors = {
    low: { pitch: 60, point: image(0.5, 1) },
    high: { pitch: 84, point: image(14.5, 1) },
  };
  it(`recovers pitch and depth across the keyboard (reflected: ${String(reflected)})`, () => {
    const map = plane(anchors, keyboard, reflected);
    for (const x of [0, 0.5, 3, 7.5, 12.5, 15]) {
      for (const z of [-3, -1.4, 0, 2.1, 3]) {
        const p = map(image(x, z));
        expect(p.x).toBeCloseTo(x, 8);
        expect(p.z).toBeCloseTo(z, 8);
      }
    }
    const cal = {
      ...anchors,
      transform: keyboardTransform(anchors, keyboard, reflected),
    };
    const gap = (a: number, b: number) =>
      Math.abs(keyPoint(cal, a).x - keyPoint(cal, b).x);
    expect(gap(60, 62)).toBeGreaterThan(gap(83, 84) * 1.8);
    expect(keyPoint(cal, 72).x).toBeCloseTo(image(7.5, 1).x, 8);
    expect(keyPoint(cal, 72).y).toBeCloseTo(image(7.5, 1).y, 8);
  });
  it(`maps five fingertips to five adjacent white keys (reflected: ${String(reflected)})`, () => {
    const tips = [7.5, 8.5, 9.5, 10.5, 11.5].map((x, i) =>
      image(x, 1 + i * 0.25),
    );
    const hand = measure(
      { tips, side: "R", score: 1 },
      plane(anchors, keyboard, reflected),
    );
    expect(hand.tips.map((t) => t.under)).toEqual([72, 74, 76, 77, 79]);
    expect(
      Number(hand.tips[4]?.measured.x) - Number(hand.tips[0]?.measured.x),
    ).toBeCloseTo(4, 8);
  });
}

it("uses all four known corners without tracks and rejects collapsed views", () => {
  const corners = { ...keyboard, keys: [] };
  const p = pixel(7.5, 1);
  const image = { x: p.x / 320, y: p.y / 240 };
  expect(plane(null, corners, false)(image).x).toBeCloseTo(7.5, 8);
  expect(plane(null, corners, false)(image).z).toBeCloseTo(1, 8);
  for (const bad of [[], [p, p, p, p]]) {
    expect(plane(null, { ...corners, corners: bad }, false)(image)).toEqual(
      plane(null, null, false)(image),
    );
  }
});

it("uses the two anchors to reverse a shared mirrored preview with noisy tracks", () => {
  const image = (x: number, z: number) => {
    const p = pixel(x, z);
    return { x: 1 - p.x / 320, y: p.y / 240 };
  };
  const preview = {
    ...keyboard,
    corners: [pixel(15, 3), pixel(0, 3), pixel(0, -3), pixel(15, -3)].map(
      (p) => ({ x: 320 - p.x, y: p.y }),
    ),
    keys: keys.toReversed().map((k, i) => ({
      note: String(notes[(i + 2) % 5]),
      lean: -k.lean,
      x: 320 - k.x + (i === 4 ? 2 : 0),
    })),
  };
  const map = plane(
    {
      low: { pitch: 60, point: image(0.5, 1.5) },
      high: { pitch: 84, point: image(14.5, 0.8) },
    },
    preview,
    false,
  );
  for (const x of [1, 6, 7.5, 13]) {
    const p = map(image(x, -1));
    expect(Math.abs(p.x - x)).toBeLessThan(0.05);
    expect(Math.abs(p.z + 1)).toBeLessThan(0.05);
  }
});
