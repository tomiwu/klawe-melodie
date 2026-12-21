import { expect, it } from "vitest";
import { nominal, project } from "./camera";
import { board, keyAt } from "./keys";
import { registration } from "./registration";
import { tagCorners } from "./tags";
import { lift } from "./lift";
import { detectKeyboard } from "../camera/detect";
import { detector } from "../tracking/detection";
import { fixtureFrame } from "../camera/fixture";
import type { Input } from "../tracking/session";

function setup(x = 10) {
  const camera = { ...nominal(), center: { x, y: 365, z: -498 } };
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

it("starts a fresh scan on reset and keeps one profile after the first 2.2 seconds", () => {
  const run = detector({ mirrored: false, offsetMs: 0 });
  const frame = fixtureFrame(0, 3000);
  const hands = frame.hands.map((h) => ({
    ...h,
    world: h.world?.map((p) => ({ ...p, z: 0 })),
  }));
  let seq = 0;
  function observe(atMs: number) {
    return run({
      kind: "camera",
      seq: ++seq,
      receivedMs: atMs,
      estimatedTime: false,
      frame: { hands, atMs },
    });
  }
  for (let t = 0; t < 2200; t += 100) expect(observe(t).scanning).toBe(true);
  const locked = observe(2200);
  expect(locked.scanning).toBe(false);
  expect(locked.hands[0]?.profile?.lengthMm).toBeCloseTo(83);
  expect(observe(2400).hands[0]?.profile).toBe(locked.hands[0]?.profile);
  run({ kind: "reset", seq: ++seq, receivedMs: 2500, t: 2500 });
  expect(observe(2600).hands[0]?.profile).toBeUndefined();
});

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

it("filters new sticker poses with the same calibration", () => {
  const { cal, d } = setup();
  const pose = registration(nominal());
  pose.register(cal, d, false);
  pose.register(cal, setup(10.5).d, false);
  expect(pose.camera().center.x).toBeCloseTo(10);
  pose.register(cal, setup(12).d, false);
  expect(pose.camera().center.x).toBeCloseTo(10.5);
  pose.register(cal, setup(20).d, false);
  expect(pose.camera().center.x).toBeCloseTo(12.875);
  for (let i = 0; i < 4; i++) {
    pose.register(cal, setup(80).d, false);
    expect(pose.camera().center.x).toBeLessThan(20);
  }
  pose.register(cal, setup(80).d, false);
  expect(pose.camera().center.x).toBeCloseTo(80);
});

it("uses three matched taps with tags and ignores blocked sticker scans", () => {
  const { camera, point, d } = setup();
  const run = detector({ mirrored: true, offsetMs: 0 });
  const tags = ([0, 1] as const).map((id) => ({
    id,
    corners: tagCorners(id, 25, { dx: 3, dy: 0, dz: 0, yaw: 0 }).map((p) => {
      const q = project(camera, p);
      return { x: q.x / camera.width, y: q.y / camera.height };
    }),
  }));
  let seq = 0;
  const send = (e: Input) => run({ ...e, seq: ++seq, receivedMs: seq });
  const first = send({
    kind: "keyboard",
    t: 0,
    result: { ...d, tags },
    blocked: true,
  });
  expect(first.registered).toBe(true);
  expect(first.tagOffset).toBeUndefined();
  for (const pitch of [60, 84, 72]) {
    send({
      kind: "camera",
      captureId: seq,
      estimatedTime: false,
      frame: {
        atMs: seq,
        hands: [{ side: "R", score: 1, tips: [point(48), point(pitch)] }],
      },
    });
    const captureId = seq - 1;
    const result = send({
      kind: "midi",
      event: { t: seq, data: [144, pitch, 90] },
    });
    expect(result.captureId).toBe(captureId);
    expect(result.held[0]?.pitch).toBe(pitch);
    if (pitch === 72) expect(result.tagOffset?.dx).toBeCloseTo(3);
    send({ kind: "midi", event: { t: seq, data: [128, pitch, 0] } });
  }
  const scan = (blocked: boolean) =>
    send({ kind: "keyboard", t: seq, result: setup(23).d, blocked });
  expect(scan(true).camera?.center.x).toBeCloseTo(10);
  expect(scan(false).camera?.center.x).toBeCloseTo(10);
  const play = send({ kind: "midi", event: { t: seq, data: [144, 66, 90] } });
  const moved = tags.map((tag) => ({
    ...tag,
    corners: tag.corners.map((p) => ({ ...p, x: p.x + 0.01 })),
  }));
  const during = send({
    kind: "keyboard",
    t: seq,
    result: { ...d, tags: moved },
  });
  expect(during.camera).toBe(play.camera);
  send({ kind: "reset", t: seq });
  const after = send({
    kind: "keyboard",
    t: seq,
    result: { ...d, tags: moved },
  });
  expect(after.camera?.center.x).not.toBeCloseTo(10);
});

it("locks a rigid offset once and returns to stickers on tag loss", () => {
  const { camera, cal, d } = setup();
  const pose = registration(nominal());
  const offset = { dx: 4, dy: -2, dz: 8, yaw: -2 };
  const tags = ([0, 1] as const).map((id) => ({
    id,
    corners: tagCorners(id, 32, offset).map((p) => {
      const q = project(camera, p);
      return { x: q.x / camera.width, y: q.y / camera.height };
    }),
  }));
  pose.observe(tags, 32, false);
  pose.register(cal, { ...d, stickers: [] }, false);
  expect(pose.offset()).toBeUndefined();
  pose.register(cal, { ...d, keys: [] }, false);
  const locked = pose.offset();
  for (const key of ["dx", "dy", "dz", "yaw"] as const)
    expect(locked?.[key]).toBeCloseTo(offset[key], 3);
  expect(pose.error()?.mm).toBeLessThan(0.001);
  pose.observe(tags, 32, false);
  pose.register(cal, setup(20).d, false);
  expect(pose.camera().center.x).toBeCloseTo(10);
  expect(pose.offset()).toBe(locked);
  pose.observe([], 32, false);
  pose.register(cal, setup(20).d, false);
  expect(pose.source()).toBe("stickers");
  expect(pose.camera().center.x).toBeCloseTo(10);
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
