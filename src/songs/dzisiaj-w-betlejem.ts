import {
  DO,
  DO_HIGH,
  FA,
  LA,
  MI,
  RE,
  SI,
  SOL,
  buildNotes,
  type Step,
} from "./build";
import type { Song } from "./types";

// Dzisiaj w Betlejem, traditional Polish carol, 4/4, first verse and refrain, in C major.
// This is our own transcription of the traditional tune, no copied sheet music.
// The pitches and lengths need a check by ear (issue #11, label needs-validation).
// See docs/song-sources.md.
// Solfege (do = C4 = 60, high do = C5 = 72):
//   Dzisiaj w Betlejem wesoła nowina:   sol sol sol mi | sol la sol.
//   Że Panna czysta porodziła Syna:     la la la fa | la si do'.
//   Chrystus się rodzi, nas oswobodzi:  do' si la sol | la sol fa.
//   Chwała na wysokości:                re mi fa re | do.
const LINE_1: Step[] = [
  [SOL, 1],
  [SOL, 1],
  [SOL, 1],
  [MI, 1],
  [SOL, 1],
  [LA, 1],
  [SOL, 2],
];
const LINE_2: Step[] = [
  [LA, 1],
  [LA, 1],
  [LA, 1],
  [FA, 1],
  [LA, 1],
  [SI, 1],
  [DO_HIGH, 2],
];
const LINE_3: Step[] = [
  [DO_HIGH, 1],
  [SI, 1],
  [LA, 1],
  [SOL, 1],
  [LA, 1],
  [SOL, 1],
  [FA, 2],
];
const LINE_4: Step[] = [
  [RE, 1],
  [MI, 1],
  [FA, 1],
  [RE, 1],
  [DO, 4],
];

export const dzisiajWBetlejem: Song = {
  id: "dzisiaj-w-betlejem",
  title: "Dzisiaj w Betlejem",
  bpm: 96,
  beatsPerBar: 4,
  notes: buildNotes([...LINE_1, ...LINE_2, ...LINE_3, ...LINE_4]),
};
