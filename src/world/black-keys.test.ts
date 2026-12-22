import { describe, expect, it } from "vitest";
import type { Tag } from "../camera/aruco";
import { detectKeyboard, type Detection } from "../camera/detect";
import type { Joint } from "../camera/types";
import { detector } from "../tracking/detection";
import { fitBlackKeys } from "./black-keys";
import { nominal, project, type Camera } from "./camera";
import { board, keyAt } from "./keys";
import { registration } from "./registration";
import { poseDelta } from "./solver";
import { tagCorners } from "./tags";

const start = nominal();
const target: Camera = {
  ...start,
  center: { x: -4, y: 500, z: -450 },
  angles: { x: 0.72, y: 0.01, z: -0.008 },
};
const stale = { dx: -4, dy: -28, dz: -2, yaw: -0.1 };
const midis = [39, 42, 44, 46, 49, 51, 54, 56, 58, 61, 63, 66, 68, 70, 73, 75];
const labels: Record<number, string> = {
  1: "C#",
  3: "D#",
  6: "F#",
  8: "G#",
  10: "A#",
};
const empty = detectKeyboard({ width: 320, height: 180, data: [] });

function image(camera: Camera, p: Joint) {
  const q = project(camera, p);
  return { x: q.x / camera.width, y: q.y / camera.height };
}

function keyboard(
  camera: Camera,
  seen = midis,
  noise: (i: number) => number = () => 0,
): Detection {
  const at = (x: number, y: number, z: number) => {
    const p = image(camera, { x, y, z });
    return { x: p.x * empty.width, y: p.y * empty.height };
  };
  const line = (y: number, z: number) => {
    const a = at(-300, y, z),
      b = at(300, y, z);
    const tilt = (b.y - a.y) / (b.x - a.x);
    return { tilt, y: a.y + tilt * (empty.width / 2 - a.x) };
  };
  const edges = [line(11, -54.8), line(5.5, -136.8)].sort((a, b) => a.y - b.y);
  const [top, bottom] = edges as [(typeof edges)[0], (typeof edges)[0]];
  const mid = Math.floor((top.y + bottom.y) / 2);
  const keys = seen.map((midi, i) => {
    const { x } = keyAt(midi);
    const a = at(x, 11, -54.8),
      b = at(x, 5.5, -136.8);
    const lean = (b.x - a.x) / (b.y - a.y);
    return {
      x: a.x + lean * (mid + 0.5 - a.y) + noise(i),
      lean,
      note: String(labels[midi % 12]),
    };
  });
  return {
    ...empty,
    found: true,
    keys: keys.sort((a, b) => a.x - b.x),
    mid,
    bandTop: top.y,
    bandBottom: bottom.y,
    bandTilts: [top.tilt, bottom.tilt],
  };
}

function slopedTags(camera: Camera): Tag[] {
  const slope = (14 * Math.PI) / 180;
  return ([0, 1] as const).map((id) => ({
    id,
    corners: tagCorners(id, 25).map(({ x, z }) => {
      const run = z + 156.8;
      return image(camera, {
        x: x + (id ? 7 : -9),
        y: 12 - run * Math.sin(slope),
        z: -156.8 + run * Math.cos(slope),
      });
    }),
  }));
}

function check(pose: Camera, camera = target, mm = 0.1) {
  const delta = poseDelta(camera, pose);
  expect(delta.mm).toBeLessThan(mm);
  expect(delta.degrees).toBeLessThan(mm / 4);
}

describe.each([
  ["both tags", slopedTags(target)],
  ["the first tag", slopedTags(target).slice(0, 1)],
  ["the second tag", slopedTags(target).slice(1)],
])("with %s on a sloped panel", (_, tags) => {
  it.each([undefined, stale])(
    "fits the black keys with offset %o",
    (offset) => {
      const coarse = registration(start);
      coarse.observe(tags, 25, false);
      expect(poseDelta(target, coarse.camera()).mm).toBeGreaterThan(20);
      const pose = registration(start, offset);
      pose.observe(tags, 25, false, keyboard(target));
      check(pose.camera());
      expect(pose.offset()).toBeUndefined();
      expect(pose.source()).toBe("aruco");
      expect(pose.error()?.px).toBeLessThan(0.05);
    },
  );
});

it("fits noisy keys when a hand hides some of them", () => {
  const tags = slopedTags(target);
  const seen = midis.filter((midi) => midi < 54 || midi > 60);
  const noise = (i: number) => (i === 3 ? 4 : 0.1 * Math.sin(7 * i));
  const pose = registration(start);
  pose.observe(tags, 25, false, keyboard(target, seen, noise));
  check(pose.camera(), target, 10);
});

it("matches the far keys after a gap shifts the note names", () => {
  const seen = [...midis, 92, 94];
  const d = keyboard(target, seen);
  const keys = d.keys.map((key, i) =>
    i < 16 ? key : { ...key, note: i === 16 ? "F#" : "G#" },
  );
  const result = fitBlackKeys(target, { ...d, keys }, false);
  const xs = new Set(result?.pairs.map((pair) => pair.world.x));
  expect([...xs]).toEqual(seen.map((midi) => keyAt(midi).x));
});

it("reads the reversed order from the front of the keyboard", () => {
  const camera = {
    ...start,
    center: { x: 0, y: 420, z: 440 },
    angles: { x: 0.69, y: Math.PI, z: 0 },
  };
  const d = keyboard(camera);
  const classes = midis.toReversed().map((midi) => midi % 12);
  const swap: Record<number, string> = {
    10: "F#",
    8: "G#",
    6: "A#",
    3: "C#",
    1: "D#",
  };
  const keys = d.keys.map((key, i) => ({
    ...key,
    note: String(swap[Number(classes[i])]),
  }));
  const result = fitBlackKeys(camera, { ...d, keys }, false);
  check(result?.pose ?? start, camera);
});

it("keeps the tag pose when the keys do not give a fit", () => {
  const d = keyboard(target);
  const flat = d.keys.map((key) => ({ ...key, x: 160 }));
  const { bandTop, ...noTop } = d;
  expect(bandTop).toBeDefined();
  for (const bad of [
    { ...d, found: false },
    { ...d, keys: d.keys.slice(0, 5) },
    noTop,
    { ...d, bandBottom: undefined },
    { ...d, keys: flat },
    { ...d, keys: d.keys.map((key) => ({ ...key, note: "" })) },
  ])
    expect(fitBlackKeys(target, bad as Detection, false)).toBeUndefined();
});

it("uses keys under blocked scans before any note and holds the pose", () => {
  const run = detector({ mirrored: true, offsetMs: 0, tagOffset: stale });
  let seq = 0;
  const scan = (camera: Camera, tags: Tag[], keys = midis) =>
    run({
      kind: "keyboard",
      t: seq,
      seq: ++seq,
      receivedMs: seq,
      blocked: true,
      result: { ...keyboard(camera, keys), tags },
    });
  const first = scan(target, slopedTags(target));
  expect(first.calibration).toBeNull();
  expect(first.tagOffset).toBeUndefined();
  check(first.camera ?? start);
  const jitter = { ...target, center: { ...target.center, x: -2 } };
  for (const tags of [slopedTags(jitter), slopedTags(jitter).slice(1), []])
    expect(scan(jitter, tags).camera).toBe(first.camera);
  expect(scan(target, slopedTags(target), []).camera).toBe(first.camera);
  const next = {
    ...target,
    center: { x: 40, y: 470, z: -480 },
    angles: { ...target.angles, x: 0.68 },
  };
  for (let i = 0; i < 4; i++)
    expect(scan(next, slopedTags(next)).camera).toBe(first.camera);
  check(scan(next, slopedTags(next)).camera ?? start, next);
  run({ kind: "resetOffset", t: seq, seq: ++seq, receivedMs: seq });
  check(scan(target, slopedTags(target)).camera ?? start);
});

it("does not let taps or stickers move a keys pose", () => {
  const pose = registration(start);
  pose.observe(slopedTags(target), 25, false, keyboard(target));
  const held = pose.camera();
  for (const midi of [60, 72, 84])
    pose.refine(midi, image(target, { x: keyAt(midi).x + 5, y: -6, z: -54 }));
  const stickers = board()
    .filter((key) => !key.black && key.midi >= 60 && key.midi <= 84)
    .map((key) => ({
      ...image(target, { x: key.x + 5, y: 0, z: -24 }),
      pitchClass: key.midi % 12,
    }));
  const anchor = (pitch: number) => ({
    pitch,
    point: image(target, { x: keyAt(pitch).x, y: -6, z: -54 }),
  });
  const calibration = { low: anchor(60), high: anchor(84) };
  pose.register(calibration, { ...empty, stickers }, false);
  expect(pose.camera()).toBe(held);
  expect(pose.offset()).toBeUndefined();
});
