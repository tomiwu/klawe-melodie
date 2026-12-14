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

// Gdy śliczna Panna, traditional Polish carol (a lullaby), 3/4, first verse and refrain, in C major.
// This is our own transcription of the traditional tune, no copied sheet music.
// The pitches and lengths need a check by ear (issue #11, label needs-validation).
// See docs/song-sources.md.
// Solfege (do = C4 = 60, high do = C5 = 72):
//   Gdy śliczna Panna Syna kołysała:   mi. sol | do'. si | la. sol | mi.
//   Li-li laj, moje Dzieciąteczko:     sol. sol | la. fa | fa. re | do.
const VERSE: Step[] = [
  [MI, 2],
  [SOL, 1],
  [DO_HIGH, 2],
  [SI, 1],
  [LA, 2],
  [SOL, 1],
  [MI, 3],
];
const REFRAIN: Step[] = [
  [SOL, 2],
  [SOL, 1],
  [LA, 2],
  [FA, 1],
  [FA, 2],
  [RE, 1],
  [DO, 3],
];

export const gdySlicznaPanna: Song = {
  id: "gdy-sliczna-panna",
  title: "Gdy śliczna Panna",
  bpm: 72,
  beatsPerBar: 3,
  notes: buildNotes([...VERSE, ...REFRAIN]),
};
