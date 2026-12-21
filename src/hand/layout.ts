import { isBlackKey } from "../notes/colours";
import { POSITIONS } from "./positions";

const LOW = 60;
const HIGH = 84;

const PITCHES = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);

export const WHITE_PITCHES: readonly number[] = PITCHES.filter(
  (pitch) => !isBlackKey(pitch),
);
export const BLACK_PITCHES: readonly number[] = PITCHES.filter(isBlackKey);

export function whiteIndex(pitch: number): number {
  return WHITE_PITCHES.indexOf(pitch);
}

export function keyX(pitch: number): number | null {
  const white = whiteIndex(pitch);
  if (white !== -1) return white + 0.5;
  if (!BLACK_PITCHES.includes(pitch)) return null;
  return whiteIndex(pitch - 1) + 1;
}

export function handX(position: number): number {
  const thumb = (POSITIONS[position] ?? POSITIONS[0])?.keys[0] ?? LOW;
  return keyX(thumb) ?? 0.5;
}

export function thumbX(thumb: number): number {
  return keyX(thumb) ?? 0.5;
}

export function fingerX(finger: number): number {
  return finger - 1;
}
