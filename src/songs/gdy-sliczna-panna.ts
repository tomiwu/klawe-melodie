import { buildNotes, type Step } from "./build";
import type { Song } from "./types";

// Gdy śliczna Panna, traditional Polish carol, 4/4, C major.
// Source: https://prostenuty.pl/gdy-sliczna-panna-proste-nuty/ (see docs/song-sources.md).
// A step is [MIDI pitch, length in beats]. C4 = 60.
// Form: p1 p2 p3 p4 p1 p2 p3 p4 li laj mo ko.

const P1: Step[] = [
  [67, 2],
  [69, 1],
  [71, 1],
];
const P2: Step[] = [
  [72, 2],
  [72, 2],
];
const P3: Step[] = [
  [74, 1],
  [77, 1],
  [76, 1],
  [74, 1],
];
const P4: Step[] = [
  [74, 2],
  [72, 2],
];
const LI: Step[] = [
  [76, 1],
  [74, 1],
  [76, 1],
  [72, 1],
];
const LAJ: Step[] = [[74, 4]];
const MO: Step[] = [
  [71, 1],
  [74, 1],
  [72, 1],
  [71, 1],
];
const KO: Step[] = [
  [69, 2],
  [67, 2],
];

export const gdySlicznaPanna: Song = {
  id: "gdy-sliczna-panna",
  title: "Gdy śliczna Panna",
  bpm: 72,
  beatsPerBar: 4,
  notes: buildNotes([
    ...P1,
    ...P2,
    ...P3,
    ...P4,
    ...P1,
    ...P2,
    ...P3,
    ...P4,
    ...LI,
    ...LAJ,
    ...MO,
    ...KO,
  ]),
};
