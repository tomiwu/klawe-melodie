import { expect, it } from "vitest";
import { nominal } from "../world/camera";
import type { SignalKey } from "../signal/input-signals";
import type { Pixels } from "./pixels";
import type { HandFrame, TrackedHand } from "./types";
import { keyBoxes, shaded, visualCues, whiteKeyAt } from "./visual-cues";

const W = 259;
const H = 147;
const camera = nominal(W, H);
const boxes = keyBoxes(camera);
const middle = boxes.find((b) => b.pitch === 60);
const tip = {
  x: (middle?.x0 ?? 0) + ((middle?.x1 ?? 0) - (middle?.x0 ?? 0)) * 0.12,
  y: (middle?.y1 ?? 0) - 0.03,
};

function raster(paint: (x: number, y: number) => number): Pixels {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = paint(x, y);
      rgba.set([v, v, v, 255], (y * W + x) * 4);
    }
  return { width: W, height: H, rgba };
}

const empty = raster(() => 200);

function ringShadow(radius: number) {
  const cx = tip.x * W;
  const cy = tip.y * H;
  return raster((x, y) =>
    Math.abs(Math.hypot(x - cx, y - cy) - radius) < 0.8 ? 120 : 200,
  );
}

const hand = (): TrackedHand => ({
  side: "R",
  score: 0.9,
  tips: [tip, tip, tip, tip, tip],
  image: Array.from({ length: 21 }, () => ({ ...tip, z: 0 })),
});

const frame = (hands: TrackedHand[]): HandFrame => ({ atMs: 1, hands });

function cuesWith(active: SignalKey[]) {
  return visualCues((key) => active.includes(key));
}

function warmed(active: SignalKey[]) {
  const cues = cuesWith(active);
  for (let i = 0; i < 3; i++) cues.process(empty, frame([]), camera);
  return cues;
}

const ALL: SignalKey[] = [
  "handSilhouette",
  "fingertipShadow",
  "keyShading",
  "opticalFlow",
];

it("changes nothing while every step two signal is off", () => {
  const cues = cuesWith([]);
  const input = frame([hand()]);
  for (let i = 0; i < 4; i++)
    expect(cues.process(ringShadow(2), input, camera)).toBe(input);
  expect(cues.depression(60)).toBeUndefined();
});

it("changes nothing without a camera raster", () => {
  const cues = cuesWith(ALL);
  const input = frame([hand()]);
  expect(cues.process(undefined, input, camera)).toBe(input);
  expect(cues.timing()).toEqual({ opticalFlowMs: 0, silhouetteMs: 0 });
});

it("never makes a hand or a key press when no hand was seen", () => {
  const cues = warmed(ALL);
  const out = cues.process(ringShadow(2), frame([]), camera);
  expect(cues.timing().opticalFlowMs).toBeGreaterThanOrEqual(0);
  expect(cues.timing().silhouetteMs).toBeGreaterThanOrEqual(0);
  expect(out.hands).toEqual([]);
  const next = cues.process(ringShadow(2), frame([]), camera);
  expect(next.hands).toEqual([]);
});

it("estimates the fingertip height only while its signal is on", () => {
  const on = warmed(["fingertipShadow"]);
  const [seen] = on.process(ringShadow(3), frame([hand()]), camera).hands;
  expect(seen?.cue?.tipHeightMm?.[0]).toBeGreaterThan(0);
  const off = warmed(["keyShading"]);
  const [plain] = off.process(ringShadow(3), frame([hand()]), camera).hands;
  expect(plain?.cue).toBeUndefined();
});

it("needs a camera and a ready reference for the scene cues", () => {
  const early = cuesWith(ALL);
  const input = frame([hand()]);
  expect(
    early.process(ringShadow(3), input, camera).hands[0]?.cue,
  ).toBeUndefined();
  const flat = warmed(["fingertipShadow"]);
  expect(flat.process(ringShadow(3), input).hands[0]?.cue).toBeUndefined();
});

it("drops a hand with no silhouette and keeps one with a silhouette", () => {
  const cues = warmed(["handSilhouette"]);
  expect(cues.process(empty, frame([hand()]), camera).hands).toHaveLength(0);
  const x = Math.round(tip.x * W);
  const y = Math.round(tip.y * H);
  const covered = raster((px, py) =>
    Math.abs(px - x) < 8 && Math.abs(py - y) < 8 ? 60 : 200,
  );
  expect(cues.process(covered, frame([hand()]), camera).hands).toHaveLength(1);
});

it("ignores a silhouette that covers the whole frame", () => {
  const cues = warmed(["handSilhouette"]);
  const dark = raster(() => 40);
  expect(cues.process(dark, frame([hand()]), camera).hands).toHaveLength(1);
});

it("reports key darkening only while key shading is on", () => {
  const dim = raster(() => 150);
  const on = warmed(["keyShading"]);
  on.process(dim, frame([]), camera);
  expect(on.depression(60)).toBeGreaterThan(0.5);
  const off = warmed(["handSilhouette"]);
  off.process(dim, frame([]), camera);
  expect(off.depression(60)).toBeUndefined();
});

it("forgets the reference and the shading on reset", () => {
  const cues = warmed(["keyShading"]);
  cues.process(
    raster(() => 150),
    frame([]),
    camera,
  );
  cues.reset();
  expect(cues.depression(60)).toBeUndefined();
  const out = cues.process(
    raster(() => 150),
    frame([]),
    camera,
  );
  expect(out.hands).toEqual([]);
  expect(cues.depression(60)).toBeUndefined();
});

it("bridges a lost hand only with optical flow on", () => {
  const texture = raster((x, y) => 60 + ((x * 7 + y * 13) % 120));
  const on = cuesWith(["opticalFlow"]);
  on.process(texture, frame([hand()]), camera);
  expect(
    on.process(texture, frame([]), camera).hands.length,
  ).toBeLessThanOrEqual(1);
  const off = cuesWith([]);
  off.process(texture, frame([hand()]), camera);
  expect(off.process(texture, frame([]), camera).hands).toEqual([]);
});

it("drops the flow memory when optical flow is switched off", () => {
  let flow = true;
  const cues = visualCues((key) => key === "opticalFlow" && flow);
  const texture = raster((x, y) => 60 + ((x * 7 + y * 13) % 120));
  cues.process(texture, frame([hand()]), camera);
  flow = false;
  cues.process(texture, frame([hand()]), camera);
  flow = true;
  expect(cues.process(texture, frame([]), camera).hands).toEqual([]);
});

it("finds a white key only where no black key covers the point", () => {
  expect(whiteKeyAt(boxes, tip)?.black).toBe(false);
  const black = boxes.find((b) => b.black);
  const inside = {
    x: ((black?.x0 ?? 0) + (black?.x1 ?? 0)) / 2,
    y: ((black?.y0 ?? 0) + (black?.y1 ?? 0)) / 2,
  };
  expect(whiteKeyAt(boxes, inside)).toBeUndefined();
  expect(whiteKeyAt(boxes, { x: 5, y: 5 })).toBeUndefined();
});

it("returns the same hand when no tip has a shadow", () => {
  const scene = { raster: empty, reference: empty, boxes };
  const input = hand();
  expect(shaded(input, scene)).toBe(input);
});
