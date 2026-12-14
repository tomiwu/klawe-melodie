import {
  DO,
  DO_HIGH,
  FA,
  LA,
  MI,
  RE,
  REST,
  SI,
  SOL,
  buildNotes,
  type Step,
} from "./build";
import type { Song } from "./types";

// Przybieżeli do Betlejem, traditional Polish carol, 4/4, first verse and refrain, in C major.
// This is our own transcription of the traditional tune, no copied sheet music.
// The pitches and lengths need a check by ear (issue #11, label needs-validation).
// See docs/song-sources.md.
// Solfege (do = C4 = 60, high do = C5 = 72):
//   Przybieżeli do Betlejem pasterze:        mi mi sol sol | do'. si la
//   Grając skocznie Dzieciąteczku na lirze:  sol sol fa fa | mi. (rest)
//   Chwała na wysokości:                     do' do' si la | sol. la si
//   A pokój na ziemi:                        la sol fa re | do. (rest)
const VERSE: Step[] = [
  [MI, 1],
  [MI, 1],
  [SOL, 1],
  [SOL, 1],
  [DO_HIGH, 2],
  [SI, 1],
  [LA, 1],
  [SOL, 1],
  [SOL, 1],
  [FA, 1],
  [FA, 1],
  [MI, 3],
  [REST, 1],
];
const REFRAIN: Step[] = [
  [DO_HIGH, 1],
  [DO_HIGH, 1],
  [SI, 1],
  [LA, 1],
  [SOL, 2],
  [LA, 1],
  [SI, 1],
  [LA, 1],
  [SOL, 1],
  [FA, 1],
  [RE, 1],
  [DO, 3],
  [REST, 1],
];

export const przybiezeliDoBetlejem: Song = {
  id: "przybiezeli-do-betlejem",
  title: "Przybieżeli do Betlejem",
  bpm: 112,
  beatsPerBar: 4,
  notes: buildNotes([...VERSE, ...REFRAIN]),
};
