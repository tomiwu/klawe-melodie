import { describe, expect, it } from "vitest";
import { detectKeyboard } from "../camera/detect";
import { fixtureFrame } from "../camera/fixture";
import type { Joint, TrackedHand } from "../camera/types";
import { detector } from "../tracking/detection";
import type { Input } from "../tracking/session";
import { backProject, nominal, orient, project, type Camera } from "./camera";
import { board, keyAt } from "./keys";
import { lift } from "./lift";
import { pointCloud } from "./point-cloud";
import { registration } from "./registration";
import { fitPose, fitRigid } from "./solver";
import { locate, tagCorners } from "./tags";

const start = nominal();
const empty = detectKeyboard({ width: 320, height: 180, data: [] });

function view(x: number, y: number, z: number, roll = 0): Camera {
  const range = Math.hypot(x, z + 68);
  return {
    ...start,
    center: { x, y, z },
    angles: {
      x: Math.atan2(y, range),
      y: range ? Math.atan2(-x, -68 - z) : 0,
      z: roll,
    },
  };
}

const views = {
  back: view(28, 430, -530, 0.03),
  overhead: view(0, 600, -68),
  front: view(-30, 390, 440, -0.04),
  left: view(-620, 440, -68),
  right: view(620, 440, -68),
  steep: view(10, 650, -56, 0.08),
  low: view(-160, 165, 540),
  oblique: view(470, 580, -410, 0.13),
};

function image(camera: Camera, world: Joint) {
  const p = project(camera, world);
  return { x: p.x / camera.width, y: p.y / camera.height };
}

function matches(camera: Camera) {
  return [-120, -20].flatMap((z) =>
    [-200, -100, 0, 100, 200].map((x) => {
      const world = { x, y: 0, z };
      return { world, pixel: project(camera, world) };
    }),
  );
}

function check(pose: Camera | undefined, camera: Camera) {
  expect(pose).toBeDefined();
  if (!pose) return;
  for (const axis of ["x", "y", "z"] as const)
    expect(pose.center[axis]).toBeCloseTo(camera.center[axis], 2);
  const hand = { x: -42, y: 115, z: 55 };
  const p = project(pose, hand);
  const q = project(camera, hand);
  expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.01);
}

function landmarks(camera: Camera, low = 60, high = 84) {
  const anchor = (pitch: number) => ({
    pitch,
    point: image(camera, { x: keyAt(pitch).x, y: -6, z: -54 }),
  });
  const stickers = board()
    .filter((k) => !k.black && k.midi >= low && k.midi <= high)
    .map((k) => ({
      ...image(camera, { x: k.x, y: 0, z: -24 }),
      pitchClass: k.midi % 12,
    }))
    .filter((p) => p.x >= 0 && p.x < 1 && p.y >= 0 && p.y < 1);
  return { anchor, result: { ...empty, stickers } };
}

function raster(camera: Camera, bias = 0, raised = 65) {
  const width = 129,
    height = 73;
  const inverse = new Float32Array(width * height);
  const rgba = new Uint8ClampedArray(inverse.length * 4);
  const middle = Math.floor(inverse.length / 2);
  for (let i = 0; i < inverse.length; i++) {
    const pixel = {
      x: (((i % width) + 0.5) * camera.width) / width,
      y: ((Math.floor(i / width) + 0.5) * camera.height) / height,
    };
    const point = backProject(camera, pixel, i === middle ? raised : 0);
    inverse[i] = 1500 / project(camera, point).depth + bias;
  }
  rgba.set([170, 98, 74, 255], 4 * middle);
  return { width, height, inverse, rgba };
}

function checkCloud(
  camera: Camera,
  frame: ReturnType<typeof raster>,
  raised = 65,
) {
  const cloud = pointCloud(camera, frame);
  if (!cloud) throw Error("No cloud");
  expect(cloud.positionsMm.length).toBeGreaterThan(300);
  expect(cloud.rgb.length).toBe(cloud.positionsMm.length);
  const i = cloud.rgb.indexOf(170);
  expect([...cloud.rgb.slice(i, i + 3)]).toEqual([170, 98, 74]);
  const center = { x: camera.width / 2, y: camera.height / 2 };
  const p = backProject(camera, center, raised);
  expect(cloud.positionsMm[i]).toBeCloseTo(p.x, 1);
  expect(cloud.positionsMm[i + 1]).toBeCloseTo(p.y, 1);
  expect(cloud.positionsMm[i + 2]).toBeCloseTo(p.z, 1);
  expect(cloud.heightAt({ x: 0.5, y: 0.5 })).toBeCloseTo(raised, 1);
  expect(cloud.heightAt({ x: 0.46, y: 0.5 })).toBeCloseTo(0, 1);
}

describe.each(Object.entries(views))("%s view", (_, camera) => {
  it("fits the pose from the default camera with a false match", () => {
    const pairs = matches(camera);
    check(fitRigid(start, pairs), camera);
    const bad = { world: { x: 20, y: 0, z: -50 }, pixel: { x: 40, y: 100 } };
    check(fitPose(start, [...pairs, bad]), camera);
  });

  it("locates tags and registers a reflected image", () => {
    const tags = ([0, 1] as const).map((id) => ({
      id,
      corners: tagCorners(id, 32).map((p) => image(camera, p)),
    }));
    check(locate(start, tags, 32, false)?.pose, camera);
    check(locate(start, tags.slice(0, 1), 32, false)?.pose, camera);
    const pose = registration(nominal(1280, 720, false));
    pose.observe(tags, 32, true);
    expect(pose.locked()).toBe(true);
    check(pose.camera(), { ...camera, mirrored: false });
  });

  it("registers a row of stickers and two taps", () => {
    const pose = registration(start);
    const { anchor, result } = landmarks(camera);
    pose.register({ low: anchor(60), high: anchor(84) }, result, false);
    expect(pose.locked()).toBe(true);
    check(pose.camera(), camera);
  });

  it("maps RGB samples to the keys and a raised hand", () => {
    checkCloud(camera, raster(camera));
  });
});

it("ignores ambiguous octaves outside the taps in a long sticker row", () => {
  const camera = view(535, 166, -377, 0.05);
  const { anchor, result } = landmarks(camera, 36, 96);
  const pose = registration(start);
  pose.register({ low: anchor(60), high: anchor(84) }, result, false);
  check(pose.camera(), camera);
});

it("uses the reversed black key pattern from the front", () => {
  const camera = view(0, 400, 450);
  const { anchor, result } = landmarks(camera);
  const black = (midi: number) =>
    image(camera, { x: keyAt(midi).x, y: 11, z: -95.8 });
  const keys = [82, 80, 78, 75, 73, 70, 68, 66, 63, 61].map((midi, i) => ({
    x: black(midi).x * result.width,
    lean: 0,
    note: String(["F#", "G#", "A#", "C#", "D#"][i % 5]),
  }));
  const pose = registration(start);
  pose.register(
    { low: anchor(60), high: anchor(84) },
    { ...result, keys, stickers: [], mid: black(61).y * result.height },
    false,
  );
  check(pose.camera(), camera);
});

it.each([views.left, view(1400, 800, -68)])(
  "registers side taps and checks the middle key at $center.x mm",
  (camera) => {
    const { anchor, result } = landmarks(camera);
    const update = detector({ mirrored: true, offsetMs: 0 });
    let seq = 0;
    const send = (e: Input) => update({ ...e, seq: ++seq, receivedMs: seq });
    send({ kind: "keyboard", result, t: 0 });
    function tap(pitch: number) {
      const tips = [anchor(48).point, anchor(pitch).point];
      send({
        kind: "camera",
        frame: { atMs: seq, hands: [{ side: "R", score: 1, tips }] },
        estimatedTime: false,
      });
      return send({ kind: "midi", event: { t: seq, data: [144, pitch, 90] } });
    }
    tap(60);
    expect(tap(84).registered).toBe(true);
    expect(tap(72).drift).toBe(false);
  },
);

it("keeps a high wrist in front of the keyboard", () => {
  checkCloud(views.front, raster(views.front, -0.5, 300), 300);
});

it("uses the raised black keys to remove an overhead depth bias", () => {
  const camera = views.overhead;
  const frame = raster(camera, -0.7);
  const black = board().filter((k) => k.black);
  const { width, height } = frame;
  frame.inverse.forEach((_, i) => {
    if (frame.rgba[i * 4]) return;
    const pixel = {
      x: (((i % width) + 0.5) * camera.width) / width,
      y: ((Math.floor(i / width) + 0.5) * camera.height) / height,
    };
    const p = backProject(camera, pixel, 11);
    if (p.z < -136.8 || p.z > -54.8) return;
    if (black.some((k) => Math.abs(p.x - k.x) < k.width / 2))
      frame.inverse[i] = 1500 / (camera.center.y - 11) - 0.7;
  });
  checkCloud(camera, frame);
});

it("rejects anchors behind the lens or outside the image", () => {
  const frame = raster(views.overhead);
  expect(
    pointCloud({ ...start, angles: { x: 0, y: Math.PI, z: 0 } }, frame),
  ).toBeUndefined();
  expect(
    pointCloud({ ...start, center: { ...start.center, x: 1400 } }, frame),
  ).toBeUndefined();
});

it("turns the bone directions with the camera roll", () => {
  const camera = view(0, 400, -468, Math.PI / 2);
  const source = fixtureFrame(0, 3000).hands[1] as TrackedHand;
  const world = source.world ?? [];
  const hand = lift(camera, source);
  const delta = {
    x: (world[4]?.x ?? 0) - (world[3]?.x ?? 0),
    y: (world[4]?.y ?? 0) - (world[3]?.y ?? 0),
    z: (world[4]?.z ?? 0) - (world[3]?.z ?? 0),
  };
  const length = 1000 * Math.hypot(delta.x, delta.y, delta.z);
  const up = orient(camera, delta).y / Math.hypot(delta.x, delta.y, delta.z);
  const rise = (hand.joints[4]?.y ?? 0) - (hand.joints[3]?.y ?? 0);
  expect(rise).toBeCloseTo((length * up) / 22.8, 6);
  expect(Math.abs(up)).toBeGreaterThan(0.1);
});

it("uses only visible keys for a partial view", () => {
  const camera = { ...views.back, center: { x: 390, y: 430, z: -530 } };
  checkCloud(camera, raster(camera, -0.65));
});
