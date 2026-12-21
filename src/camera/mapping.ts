import { isBlackKey } from "../notes/colours";
import type { Detection } from "./detect";
import { align, fit, project, unproject, type Homography } from "./homography";
import type { Point } from "./types";

export interface Anchor {
  readonly pitch: number;
  readonly point: Point;
}

export interface Calibration {
  readonly low: Anchor;
  readonly high: Anchor;
  readonly transform?: Homography;
}

const OCTAVE = 12;
const WHITES_PER_OCTAVE = 7;
const WHITES_BELOW = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

export function keyCentre(pitch: number): number {
  const octave = Math.floor(pitch / OCTAVE);
  const below =
    octave * WHITES_PER_OCTAVE + (WHITES_BELOW[pitch % OCTAVE] ?? 0);
  return isBlackKey(pitch) ? below : below + 0.5;
}

const manual: Homography = [
  [15, 0, 0],
  [0, -11.25, 10.45],
  [0, 0, 1],
];
const offsets = new Map([
  ["C#", 1],
  ["D#", 2],
  ["F#", 4],
  ["G#", 5],
  ["A#", 6],
]);
type Key = Detection["keys"][number];

function intersection(a: Point, b: Point, key: Key, mid: number) {
  const slope = (b.y - a.y) / (b.x - a.x);
  const x =
    (key.x + key.lean * (a.y - mid - slope * a.x)) / (1 - slope * key.lean);
  return { x, y: a.y + slope * (x - a.x) };
}

function positions(d: Detection) {
  let previous = 0;
  return d.keys.map((key) => {
    const offset = offsets.get(key.note);
    if (!offset) return (key.x / d.width) * 15;
    previous = offset + 7 * Math.ceil((previous + 1 - offset) / 7);
    return previous;
  });
}

function imagePoint(d: Detection, p: Point, reflected: boolean) {
  return {
    x: reflected ? 1 - p.x / d.width : p.x / d.width,
    y: p.y / d.height,
  };
}

function correspondences(d: Detection, reflected: boolean) {
  if (d.corners.length !== 4) return [];
  const [a, b, c, e] = d.corners as [Point, Point, Point, Point];
  const pair = (p: Point, x: number, z: number) => ({
    point: imagePoint(d, p, reflected),
    x,
    z,
  });
  const xs = positions(d);
  const pairs = d.keys.flatMap((key, i) => [
    pair(intersection(a, b, key, d.mid), Number(xs[i]), 3),
    pair(intersection(e, c, key, d.mid), Number(xs[i]), -3),
  ]);
  return pairs.length >= 4
    ? pairs
    : [pair(a, 0, 3), pair(b, 15, 3), pair(c, 15, -3), pair(e, 0, -3)];
}

function detected(d: Detection, reflected: boolean) {
  const h = fit(correspondences(d, reflected));
  if (!h) return null;
  const mid =
    d.keys.length < 2 ? 7.5 : project(h, { x: 0.5, y: d.mid / d.height }).x;
  const sign = reflected ? -1 : 1;
  return align(h, mid - sign * 7.5, sign);
}

function anchor(h: Homography, cal: Calibration) {
  const low = project(h, cal.low.point).x;
  const span = keyCentre(cal.high.pitch) - keyCentre(cal.low.pitch);
  const step = (project(h, cal.high.point).x - low) / span;
  if (!Number.isFinite(step) || Math.abs(step) < 1e-6) return h;
  return align(h, low - step * (keyCentre(cal.low.pitch) - 35), step);
}

export function keyboardTransform(
  cal: Calibration | null,
  d: Detection | null,
  reflected = false,
) {
  if (cal?.transform) return cal.transform;
  const h = (d?.found && detected(d, reflected)) || manual;
  return cal ? anchor(h, cal) : h;
}

export function keyPoint(calibration: Calibration, pitch: number): Point {
  const { low, high } = calibration;
  const span = keyCentre(high.pitch) - keyCentre(low.pitch);
  if (!span) return low.point;
  const h = keyboardTransform(calibration, null);
  const along = (keyCentre(pitch) - keyCentre(low.pitch)) / span;
  const start = project(h, low.point).z;
  const end = project(h, high.point).z;
  return unproject(h, keyCentre(pitch) - 35, start + along * (end - start));
}
