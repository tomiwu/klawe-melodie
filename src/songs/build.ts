import type { SongNote } from "./types";

export type Step = readonly [pitch: number, length: number];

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
