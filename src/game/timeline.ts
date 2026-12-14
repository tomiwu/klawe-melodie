import type { SongNote } from "../songs/types";

export const MIN_SPEED_PERCENT = 25;
export const MAX_SPEED_PERCENT = 100;

const MS_PER_MINUTE = 60_000;

function clampSpeed(speedPercent: number): number {
  return Math.min(MAX_SPEED_PERCENT, Math.max(MIN_SPEED_PERCENT, speedPercent));
}

// Length of one beat in ms at the given song tempo and speed (25-100 %).
function msPerBeat(bpm: number, speedPercent: number): number {
  return MS_PER_MINUTE / (bpm * (clampSpeed(speedPercent) / 100));
}

export function beatsToMs(
  beats: number,
  bpm: number,
  speedPercent: number,
): number {
  return beats * msPerBeat(bpm, speedPercent);
}

export function msToBeats(
  ms: number,
  bpm: number,
  speedPercent: number,
): number {
  return ms / msPerBeat(bpm, speedPercent);
}

// Notes that sound at some time in the window [fromMs, toMs).
// A note that ends exactly at fromMs or starts exactly at toMs is not in the window.
export function visibleNotes(
  notes: readonly SongNote[],
  bpm: number,
  speedPercent: number,
  fromMs: number,
  toMs: number,
): SongNote[] {
  if (toMs <= fromMs) return [];
  const fromBeat = msToBeats(fromMs, bpm, speedPercent);
  const toBeat = msToBeats(toMs, bpm, speedPercent);
  return notes.filter(
    (note) => note.start < toBeat && note.start + note.length > fromBeat,
  );
}
