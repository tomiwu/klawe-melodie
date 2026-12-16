import { buildNotes, type Step } from "./build";
import type { Song } from "./types";

// Cicha noc (Stille Nacht, Franz Xaver Gruber, 1818), 3/4, C major.
// Source: https://prostenuty.pl/cicha-noc-jak-zagrac-na-keyboardzie/ (see docs/song-sources.md).
// A step is [MIDI pitch, length in beats]. C4 = 60.
// Form: a e a e pok uz uz end.

const A: Step[] = [
  [67, 1.5],
  [69, 0.5],
  [67, 1],
];
const E: Step[] = [[64, 3]];
const POK: Step[] = [
  [74, 2],
  [74, 1],
  [71, 2],
  [71, 1],
  [72, 2],
  [72, 1],
  [67, 3],
];
const UZ: Step[] = [
  [69, 2],
  [69, 1],
  [72, 1],
  [71, 1],
  [69, 1],
  [67, 1.5],
  [69, 0.5],
  [67, 1],
  [64, 2],
  [64, 1],
];
const END: Step[] = [
  [74, 2],
  [74, 1],
  [77, 1],
  [74, 1],
  [71, 1],
  [72, 3],
  [76, 3],
];

export const cichaNoc: Song = {
  id: "cicha-noc",
  title: "Cicha noc",
  bpm: 80,
  beatsPerBar: 3,
  notes: buildNotes([...A, ...E, ...A, ...E, ...POK, ...UZ, ...UZ, ...END]),
};
