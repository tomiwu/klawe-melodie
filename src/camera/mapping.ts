import { isBlackKey } from "../notes/colours";
import type { Point } from "./types";

export interface Anchor {
  readonly pitch: number;
  readonly point: Point;
}

export interface Calibration {
  readonly low: Anchor;
  readonly high: Anchor;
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

export function keyPoint(calibration: Calibration, pitch: number): Point {
  const { low, high } = calibration;
  const span = keyCentre(high.pitch) - keyCentre(low.pitch);
  if (span === 0) return low.point;
  const along = (keyCentre(pitch) - keyCentre(low.pitch)) / span;
  return {
    x: low.point.x + along * (high.point.x - low.point.x),
    y: low.point.y + along * (high.point.y - low.point.y),
  };
}
