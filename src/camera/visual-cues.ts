import { board, pitchMm } from "../world/keys";
import { project, type Camera } from "../world/camera";
import type { SignalKey } from "../signal/input-signals";
import { keyboardReference } from "./keyboard-reference";
import { silhouette, supported, usable } from "./hand-silhouette";
import { shadowHeight } from "./fingertip-shadow";
import { keyShading, type KeyBox } from "./key-shading";
import { flowTracker } from "./optical-flow";
import type { Mask, Pixels } from "./pixels";
import type { HandFrame, Point, TrackedHand } from "./types";

type Enabled = (key: SignalKey) => boolean;
type Scene = { raster: Pixels; reference: Pixels; boxes: readonly KeyBox[] };

const SCENE_SIGNALS = [
  "handSilhouette",
  "fingertipShadow",
  "keyShading",
] as const;
const EMPTY: ReadonlyMap<number, number> = new Map();
const keys = board();

export function keyBoxes(camera: Camera): KeyBox[] {
  return keys.map((key) => {
    const points = key.top.map((p) => project(camera, p));
    const xs = points.map((p) => p.x / camera.width);
    const ys = points.map((p) => p.y / camera.height);
    return {
      pitch: key.midi,
      black: key.black,
      x0: Math.min(...xs),
      x1: Math.max(...xs),
      y0: Math.min(...ys),
      y1: Math.max(...ys),
    };
  });
}

function contains(box: KeyBox, p: Point) {
  return p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1;
}

export function whiteKeyAt(boxes: readonly KeyBox[], p: Point) {
  const hits = boxes.filter((box) => contains(box, p));
  return hits.length > 0 && hits.every((box) => !box.black)
    ? hits[0]
    : undefined;
}

function tipHeight(scene: Scene, tip: Point) {
  const box = whiteKeyAt(scene.boxes, tip);
  if (!box) return undefined;
  const pxPerMm = ((box.x1 - box.x0) * scene.raster.width) / (pitchMm - 1);
  return shadowHeight({
    current: scene.raster,
    reference: scene.reference,
    tip,
    pxPerMm,
  });
}

export function shaded(hand: TrackedHand, scene: Scene): TrackedHand {
  const heights = hand.tips.map((tip) => tipHeight(scene, tip));
  if (heights.every((h) => h === undefined)) return hand;
  return { ...hand, cue: { ...hand.cue, tipHeightMm: heights } };
}

export function visualCues(isOn: Enabled) {
  const reference = keyboardReference();
  const flow = flowTracker();
  let opticalFlowMs = 0;
  let silhouetteMs = 0;
  let shading: ReadonlyMap<number, number> = EMPTY;
  let known: { camera: Camera; boxes: KeyBox[] } | undefined;
  function boxesFor(camera: Camera) {
    if (known?.camera !== camera) known = { camera, boxes: keyBoxes(camera) };
    return known.boxes;
  }
  function track(raster: Pixels, frame: HandFrame) {
    if (isOn("opticalFlow")) {
      const start = performance.now();
      const hands = flow.update(raster, frame.hands);
      opticalFlowMs = performance.now() - start;
      return hands;
    }
    flow.reset();
    return frame.hands;
  }
  function scene(raster: Pixels, camera: Camera | undefined) {
    const ref = reference.frame();
    return ref && camera
      ? { raster, reference: ref, boxes: boxesFor(camera) }
      : undefined;
  }
  function mask(current: Scene | undefined): Mask | undefined {
    if (!current || !isOn("handSilhouette")) return undefined;
    const start = performance.now();
    const found = silhouette(current.raster, current.reference);
    silhouetteMs = performance.now() - start;
    return usable(found) ? found : undefined;
  }
  function clip(hands: readonly TrackedHand[], found: Mask | undefined) {
    return found ? hands.filter((h) => supported(found, h)) : hands;
  }
  function readShading(current: Scene | undefined, found: Mask | undefined) {
    if (!current || !isOn("keyShading")) return EMPTY;
    return keyShading(current.raster, current.reference, current.boxes, found);
  }
  function shadow(hands: readonly TrackedHand[], current: Scene | undefined) {
    if (!current || !isOn("fingertipShadow")) return hands;
    return hands.map((hand) => shaded(hand, current));
  }
  function refine(hands: readonly TrackedHand[], current: Scene | undefined) {
    const found = mask(current);
    shading = readShading(current, found);
    return shadow(clip(hands, found), current);
  }
  function process(
    raster: Pixels | undefined,
    frame: HandFrame,
    camera?: Camera,
  ): HandFrame {
    opticalFlowMs = silhouetteMs = 0;
    if (!raster) return frame;
    const tracked = track(raster, frame);
    if (!SCENE_SIGNALS.some(isOn)) {
      reference.reset();
      shading = EMPTY;
      return tracked === frame.hands ? frame : { ...frame, hands: tracked };
    }
    reference.observe(raster, frame.hands.length > 0);
    return { ...frame, hands: refine(tracked, scene(raster, camera)) };
  }
  return {
    process,
    timing: () => ({ opticalFlowMs, silhouetteMs }),
    depression: (pitch: number) =>
      isOn("keyShading") ? shading.get(pitch) : undefined,
    reset() {
      reference.reset();
      flow.reset();
      shading = EMPTY;
    },
  };
}

export type VisualCues = ReturnType<typeof visualCues>;
