import { buildNotes, type Step } from "./build";
import type { Song } from "./types";

// Dzisiaj w Betlejem, traditional Polish carol, 3/4, C major.
// Source: https://prostenuty.pl/dzisiaj-w-betlejem-proste-nuty/ (see docs/song-sources.md).
// A step is [MIDI pitch, length in beats]. C4 = 60.
// Form: A B W N A B W N R1 R2 R1 R2. Phrase W ("wesoła nowina") is G5 A5 G5 F5.

const A: Step[] = [
  [72, 1],
  [72, 0.5],
  [67, 0.5],
  [72, 0.5],
  [74, 0.5],
];
const B: Step[] = [
  [76, 1],
  [76, 0.5],
  [74, 0.5],
  [76, 0.5],
  [77, 0.5],
];
const W: Step[] = [
  [79, 0.5],
  [81, 0.5],
  [79, 1],
  [77, 1],
];
const N: Step[] = [
  [76, 1],
  [74, 2],
];
const R1: Step[] = [
  [79, 1],
  [79, 0.5],
  [77, 0.5],
  [76, 0.5],
  [74, 0.5],
];
const R2: Step[] = [
  [72, 1],
  [72, 0.5],
  [67, 0.5],
  [72, 0.5],
  [76, 0.5],
];

export const dzisiajWBetlejem: Song = {
  id: "dzisiaj-w-betlejem",
  title: "Dzisiaj w Betlejem",
  bpm: 96,
  beatsPerBar: 3,
  notes: buildNotes([
    ...A,
    ...B,
    ...W,
    ...N,
    ...A,
    ...B,
    ...W,
    ...N,
    ...R1,
    ...R2,
    ...R1,
    ...R2,
  ]),
};
