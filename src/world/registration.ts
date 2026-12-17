import type { Detection } from "../camera/detect";
import type { Calibration } from "../camera/mapping";
import type { Point } from "../camera/types";
import { backProject, project, type Camera } from "./camera";
import { board, keyAt, keyContact, pitchMm, toStage, toWorld } from "./keys";
import { fitPose, refinePose, type Pair } from "./solver";

const keys = board();
const names = ["", "C#", "", "D#", "", "", "F#", "", "G#", "", "A#"];

export function pixel(camera: Camera, p: Point) {
  return { x: p.x * camera.width, y: p.y * camera.height };
}

function match(
  camera: Camera,
  calibration: Calibration,
  point: Point,
  pitchClass: number,
  reflected: boolean,
) {
  const { low, high } = calibration;
  const x = reflected ? 1 - point.x : point.x;
  const ratio = (x - low.point.x) / (high.point.x - low.point.x);
  const expected = keyAt(60).x + ratio * 14 * pitchMm;
  const key = keys.find(
    (k) => k.midi % 12 === pitchClass && Math.abs(k.x - expected) < 3 * pitchMm,
  );
  if (!key) return [];
  const world = { x: key.x, y: key.black ? 11 : 0, z: key.black ? -95.8 : -24 };
  return [{ world, pixel: pixel(camera, { x, y: point.y }) }];
}

function landmarks(
  camera: Camera,
  cal: Calibration,
  d: Detection,
  reflected: boolean,
) {
  const stickers = (d.stickers ?? []).flatMap((s) =>
    match(camera, cal, s, s.pitchClass, reflected),
  );
  const black = d.keys.flatMap((k) =>
    match(
      camera,
      cal,
      { x: k.x / d.width, y: d.mid / d.height },
      names.indexOf(k.note),
      reflected,
    ),
  );
  const stride = black.length ? 1 : Math.ceil(stickers.length / 8);
  return [...stickers.filter((_, i) => i % stride === 0), ...black];
}

function residual(camera: Camera, pairs: readonly Pair[]) {
  if (!pairs.length) return null;
  let px = 0,
    mm = 0;
  for (const { pixel: p, world: w } of pairs) {
    const q = project(camera, w);
    const r = backProject(camera, p, w.y);
    px += (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
    mm += (r.x - w.x) ** 2 + (r.z - w.z) ** 2;
  }
  return { px: Math.sqrt(px / pairs.length), mm: Math.sqrt(mm / pairs.length) };
}

function anchorPairs(camera: Camera, cal: Calibration) {
  return [cal.low, cal.high].map(({ pitch, point }) => ({
    world: { x: keyAt(pitch).x, y: -6, z: -54 },
    pixel: pixel(camera, point),
  }));
}

export function registration(initial: Camera) {
  let camera = initial;
  let fixed: Pair[] = [];
  let taps: Pair[] = [];
  let locked = false;
  function register(cal: Calibration, d: Detection, reflected: boolean) {
    const features = landmarks(camera, cal, d, reflected);
    if (locked) {
      fixed = features;
      return;
    }
    const anchors = anchorPairs(camera, cal);
    const next = fitPose(camera, [...features, ...anchors]);
    if (next === camera || next.center.z >= -136.8) return;
    fixed = features;
    camera = next;
    locked = true;
  }
  function refine(midi: number, point: Point) {
    if (!locked || fixed.length < 4) return;
    const p = pixel(camera, point);
    const key = keyAt(midi);
    const guess = toStage(backProject(camera, p, key.black ? 7 : -6));
    const target = toWorld(keyContact(midi, guess));
    taps = [...taps.slice(-39), { world: target, pixel: p }];
    const next = refinePose(camera, [...fixed, ...taps]);
    const error = residual(next, fixed);
    if (error && error.px <= (residual(camera, fixed)?.px ?? 0) + 0.01)
      camera = next;
  }
  return {
    register,
    refine,
    camera: () => camera,
    locked: () => locked,
    error: () => residual(camera, fixed),
  };
}
