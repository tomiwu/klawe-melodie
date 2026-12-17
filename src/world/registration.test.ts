import { expect, it } from "vitest";
import { nominal, project } from "./camera";
import { board, keyAt } from "./keys";
import { registration } from "./registration";
import { lift } from "./lift";
import { detectKeyboard } from "../camera/detect";
import { detector } from "../tracking/detection";
import type { Input } from "../tracking/session";

function setup() {
  const camera = { ...nominal(), center: { x: 10, y: 365, z: -498 } };
  const point = (midi: number, y = -6, z = -54) => {
    const p = project(camera, { x: keyAt(midi).x, y, z });
    return { x: p.x / camera.width, y: p.y / camera.height };
  };
  const cal = {
    low: { pitch: 60, point: point(60) },
    high: { pitch: 84, point: point(84) },
  };
  const stickers = board()
    .filter((k) => !k.black && k.midi >= 48 && k.midi <= 88)
    .map((k) => ({ ...point(k.midi, 0, -24), pitchClass: k.midi % 12 }));
  const d = {
    ...detectKeyboard({ width: 320, height: 240, data: [] }),
    found: true,
    stickers,
    mid: point(61, 11, -95.8).y * 240,
    keys: [49, 51, 54, 56, 58, 61, 63, 66, 68, 70].map((n, i) => ({
      x: point(n, 11, -95.8).x * 320,
      lean: 0,
      note: ["C#", "D#", "F#", "G#", "A#"][i % 5] ?? "",
    })),
  };
  return { camera, point, cal, d };
}

it("lifts a black tip above the white plane", () => {
  const { camera, point } = setup();
  const tip = point(61, 11, -80);
  const hand = lift(camera, {
    side: "R",
    score: 1,
    tips: [tip, point(60, 0, -25)],
    image: Array(21).fill({ ...tip, z: 0 }),
    world: Array(21).fill({ x: 0, y: 0, z: 0 }),
  });
  expect(hand.tips.map((t) => t.under)).toEqual([61, 60]);
  expect(hand.tips[0]?.measured.y).toBeCloseTo(11 / 22.8);
  expect(hand.joints).toHaveLength(21);
});

it("uses the two taps to identify sticker octaves and the black row to fix depth", () => {
  const { camera, cal, d, point } = setup();
  const pose = registration(nominal());
  pose.register(cal, { ...d, keys: [], stickers: [] }, false);
  expect(pose.locked()).toBe(false);
  expect(pose.error()).toBeNull();
  pose.refine(60, point(60));
  pose.register(cal, d, false);
  expect(pose.locked()).toBe(true);
  expect(pose.camera().center.x).toBeCloseTo(camera.center.x);
  expect(pose.error()?.px).toBeLessThan(0.01);
  pose.register(cal, d, false);
  pose.refine(61, point(61, 7, -90));
  pose.refine(60, point(60));
  expect(pose.error()?.mm).toBeLessThan(0.1);
});

it("registers a sticker row with two taps when black tracks are absent", () => {
  const { camera, cal, d } = setup();
  const pose = registration(nominal());
  pose.register(cal, { ...d, keys: [] }, false);
  expect(pose.locked()).toBe(true);
  expect(pose.camera().center.y).toBeCloseTo(camera.center.y);
});

it("registers in arrival order and never changes the MIDI pitch", () => {
  const { d, point } = setup();
  const run = detector({ mirrored: true, offsetMs: 0, imageSize: [320, 240] });
  let seq = 0;
  const send = (e: Input) => run({ ...e, seq: ++seq, receivedMs: seq });
  send({ kind: "keyboard", result: d, t: 0 });
  const tap = (pitch: number) => {
    send({
      kind: "camera",
      estimatedTime: false,
      imageSize: [1280, 720],
      frame: {
        atMs: seq,
        hands: [{ side: "R", score: 1, tips: [point(48), point(pitch)] }],
      },
    });
    const result = send({
      kind: "midi",
      event: { t: seq, data: [144, pitch, 90] },
    });
    send({ kind: "midi", event: { t: seq, data: [144, pitch, 0] } });
    return result;
  };
  tap(60);
  expect(tap(84).registered).toBe(true);
  expect(tap(72).drift).toBe(false);
  expect(tap(67).held[0]).toMatchObject({
    pitch: 67,
    chosen: { side: "R", finger: 2 },
  });
});
