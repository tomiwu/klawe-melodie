import { VISIBLE_SECONDS, type FallingNote } from "../render/layout";
import { KEYBOARD_BACK_Z, VISIBLE_LANE_LENGTH } from "./camera";

export const HIT_Z = -2;
export const FAR_Z = KEYBOARD_BACK_Z - VISIBLE_LANE_LENGTH;
export const UNITS_PER_SECOND = (HIT_Z - FAR_Z) / VISIBLE_SECONDS;

type Timing = Pick<FallingNote, "startSec" | "durationSec">;

export function frontZ(note: Timing, songSec: number): number {
  return Math.min(HIT_Z, HIT_Z + (songSec - note.startSec) * UNITS_PER_SECOND);
}

export function backZ(note: Timing, songSec: number): number {
  return (
    HIT_Z + (songSec - note.startSec - note.durationSec) * UNITS_PER_SECOND
  );
}

export function isOnTrack(note: Timing, songSec: number): boolean {
  return (
    note.startSec - songSec < VISIBLE_SECONDS &&
    songSec < note.startSec + note.durationSec
  );
}
