import type { Range } from "../camera/types";
import { colourOf } from "../notes/colours";

const HEIGHT_STEPS = 1000;
const STRENGTH_STEPS = 100;
const MAX_VELOCITY = 127;
const MIN_STRENGTH = 0.4;
const MIDDLE_HEIGHT = 0.5;
const NOTE_MS = 600;

export function heightOf(pitch: number, range: Range): number {
  if (range.high <= range.low) return MIDDLE_HEIGHT;
  const share = (pitch - range.low) / (range.high - range.low);
  const clamped = Math.min(1, Math.max(0, share));
  return Math.round(clamped * HEIGHT_STEPS) / HEIGHT_STEPS;
}

export function colourHex(pitch: number): string {
  return colourOf(pitch).slice(1).toLowerCase();
}

export function strengthOf(velocity: number): number {
  const share = Math.min(1, Math.max(MIN_STRENGTH, velocity / MAX_VELOCITY));
  return Math.round(share * STRENGTH_STEPS) / STRENGTH_STEPS;
}

export function noteCommand(
  pitch: number,
  velocity: number,
  range: Range,
): string {
  const height = String(heightOf(pitch, range));
  const strength = String(strengthOf(velocity));
  return `note ${height} ${colourHex(pitch)} ${String(NOTE_MS)} ${strength}`;
}
