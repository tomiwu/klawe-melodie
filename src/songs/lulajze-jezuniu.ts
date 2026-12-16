import { buildNotes, type Step } from "./build";
import type { Song } from "./types";

// Lulajże Jezuniu, traditional Polish carol, 3/4, C major.
// Source: https://prostenuty.pl/lulajze-jezuniu-nuty-na-keyboard/ (see docs/song-sources.md).
// A step is [MIDI pitch, length in beats]. C4 = 60. The score has no rests at the line ends.
// Form: l1 l2 lr l2 lr.

const L1: Step[] = [
  [64, 1],
  [64, 1],
  [64, 1],
  [67, 1],
  [65, 0.5],
  [64, 0.5],
  [65, 1],
  [62, 1],
  [62, 1],
  [65, 1],
  [69, 1],
  [67, 2],
];
const L2: Step[] = [
  [64, 1],
  [64, 1],
  [64, 1],
  [67, 1],
  [65, 0.5],
  [64, 0.5],
  [65, 1],
  [62, 1],
  [67, 1.5],
  [65, 0.5],
  [65, 1],
  [64, 2],
];
const LR: Step[] = [
  [67, 1],
  [67, 1],
  [72, 0.5],
  [71, 0.5],
  [69, 1],
  [69, 1.5],
  [67, 0.5],
  [65, 1],
  [65, 1],
  [69, 1],
  [69, 1],
  [67, 2],
];

export const lulajzeJezuniu: Song = {
  id: "lulajze-jezuniu",
  title: "Lulajże Jezuniu",
  bpm: 84,
  beatsPerBar: 3,
  notes: buildNotes([...L1, ...L2, ...LR, ...L2, ...LR]),
};
