// Geometry of the keyboard in the hand view (issue 34). Pure code.
// One white key is 1 unit wide. The x axis runs from C4 (left) to C6 (right).
import { isBlackKey } from "../notes/colours";
import { POSITIONS } from "./positions";

const LOW = 60;
const HIGH = 84;

const PITCHES = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);

export const WHITE_PITCHES: readonly number[] = PITCHES.filter(
  (pitch) => !isBlackKey(pitch),
);
export const BLACK_PITCHES: readonly number[] = PITCHES.filter(isBlackKey);

// Index of a white key from the left, or -1 for a black key or a pitch that
// the keyboard does not have.
export function whiteIndex(pitch: number): number {
  return WHITE_PITCHES.indexOf(pitch);
}

// The x of the centre of a key. A black key sits on the edge between the white
// key below it and the white key above it. Null: no such key.
export function keyX(pitch: number): number | null {
  const white = whiteIndex(pitch);
  if (white !== -1) return white + 0.5;
  if (!BLACK_PITCHES.includes(pitch)) return null;
  return whiteIndex(pitch - 1) + 1;
}

// The x of the hand: the thumb (finger 1) is over the first key of the
// position. An unknown position gives the first position.
export function handX(position: number): number {
  const thumb = (POSITIONS[position] ?? POSITIONS[0])?.keys[0] ?? LOW;
  return keyX(thumb) ?? 0.5;
}

// The x of a finger (1 to 5) from the thumb. The five keys of a position are
// five white keys in a row.
export function fingerX(finger: number): number {
  return finger - 1;
}
