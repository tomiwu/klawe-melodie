import type { SongNote } from "./types";

// A step is a pitch and a length in beats. Steps follow each other in time.
export type Step = readonly [pitch: number, length: number];

// Pitch value of a rest: it takes time but makes no note.
export const REST = -1;

export function buildNotes(steps: readonly Step[]): SongNote[] {
  const notes: SongNote[] = [];
  let start = 0;
  for (const [pitch, length] of steps) {
    if (pitch !== REST) notes.push({ pitch, start, length });
    start += length;
  }
  return notes;
}
