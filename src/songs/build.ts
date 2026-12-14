import type { SongNote } from "./types";

// A step is a pitch and a length in beats. Steps follow each other in time.
export type Step = readonly [pitch: number, length: number];

// Pitch value of a rest: it takes time but makes no note.
export const REST = -1;

// Note names for song data, middle C = 60. Higher octave has a prime mark.
export const DO = 60;
export const RE = 62;
export const MI = 64;
export const FA = 65;
export const SOL = 67;
export const LA = 69;
export const SI = 71;
export const DO_HIGH = 72;
export const RE_HIGH = 74;
export const MI_HIGH = 76;
export const FA_HIGH = 77;
export const SOL_HIGH = 79;

export function buildNotes(steps: readonly Step[]): SongNote[] {
  const notes: SongNote[] = [];
  let start = 0;
  for (const [pitch, length] of steps) {
    if (pitch !== REST) notes.push({ pitch, start, length });
    start += length;
  }
  return notes;
}
