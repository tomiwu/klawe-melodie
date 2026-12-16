import { buildNotes, type Step } from "./build";
import type { Song } from "./types";

// Przybieżeli do Betlejem, traditional Polish carol, 4/4, C major.
// Source: https://prostenuty.pl/przybiezeli-do-betlejem-jak-zagrac-na-keyboardzie/
// (see docs/song-sources.md). A step is [MIDI pitch, length in beats]. C4 = 60.
// The written score has B3 (59), below the lowest key of the app (60).
// These steps are the score transposed up 12 semitones.
// Form: v1 v2 v1 v2 r1 r2 r3 r4 r1 r2.

const V1: Step[] = [
  [72, 0.5],
  [71, 0.5],
  [72, 0.5],
  [74, 0.5],
  [76, 0.5],
  [74, 0.5],
  [76, 0.5],
  [77, 0.5],
];
const V2: Step[] = [
  [79, 1],
  [81, 1],
  [79, 2],
];
const R1: Step[] = [
  [84, 1],
  [79, 0.5],
  [79, 0.5],
  [81, 0.5],
  [79, 0.5],
  [77, 0.5],
  [76, 0.5],
];
const R2: Step[] = [
  [77, 1],
  [77, 0.5],
  [81, 0.5],
  [79, 0.5],
  [77, 0.5],
  [76, 0.5],
  [74, 0.5],
];
const R3: Step[] = [
  [76, 1],
  [77, 1],
  [79, 2],
];
const R4: Step[] = [
  [76, 1],
  [74, 1],
  [72, 2],
];

export const przybiezeliDoBetlejem: Song = {
  id: "przybiezeli-do-betlejem",
  title: "Przybieżeli do Betlejem",
  bpm: 112,
  beatsPerBar: 4,
  notes: buildNotes([
    ...V1,
    ...V2,
    ...V1,
    ...V2,
    ...R1,
    ...R2,
    ...R3,
    ...R4,
    ...R1,
    ...R2,
  ]),
};
