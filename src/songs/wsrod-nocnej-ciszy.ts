import {
  DO_HIGH,
  FA_HIGH,
  MI_HIGH,
  RE_HIGH,
  SI,
  SOL,
  buildNotes,
} from "./build";
import type { Song } from "./types";

// Wśród nocnej ciszy, traditional Polish carol, C major, 4/4, no pickup note.
// Source: melody supplied by Tomasz Wujec, read from a public-domain score on prostenuty.pl (14 December 2026).
// Beat values: q = 1, h = 2, w = 4, dq = 1.5, e = 0.5. C4 = 60 = middle C. "H" in Polish is B natural (SI = 71).
// Solfege by phrase (do = C4, high do = C5 = 72):
//   Wśród nocnej ciszy głos się rozchodzi:  do' re' si | do' sol | mi' mi' fa' re' | mi'
//   Wstańcie, pasterze, Bóg się nam rodzi:  do' re' si | do' sol | mi' mi' fa' re' | mi'
//   Refrain (played two times):
//     Czym prędzej się wybierajcie:         do' mi' do' mi' | fa'. re'e si sol
//     Do Betlejem pospieszajcie:            do' mi' do' mi' | fa'. re'e si sol
//     Przywitać Pana:                       do' do' re' re' | mi'
//     Przywitać Pana:                       do' do' re' re' | do'
const PHRASE: ReadonlyArray<readonly [number, number]> = [
  [DO_HIGH, 2],
  [RE_HIGH, 1],
  [SI, 1],
  [DO_HIGH, 2],
  [SOL, 2],
  [MI_HIGH, 1],
  [MI_HIGH, 1],
  [FA_HIGH, 1],
  [RE_HIGH, 1],
  [MI_HIGH, 4],
];

const REFRAIN: ReadonlyArray<readonly [number, number]> = [
  [DO_HIGH, 1],
  [MI_HIGH, 1],
  [DO_HIGH, 1],
  [MI_HIGH, 1],
  [FA_HIGH, 1.5],
  [RE_HIGH, 0.5],
  [SI, 1],
  [SOL, 1],
  [DO_HIGH, 1],
  [MI_HIGH, 1],
  [DO_HIGH, 1],
  [MI_HIGH, 1],
  [FA_HIGH, 1.5],
  [RE_HIGH, 0.5],
  [SI, 1],
  [SOL, 1],
  [DO_HIGH, 1],
  [DO_HIGH, 1],
  [RE_HIGH, 1],
  [RE_HIGH, 1],
  [MI_HIGH, 4],
  [DO_HIGH, 1],
  [DO_HIGH, 1],
  [RE_HIGH, 1],
  [RE_HIGH, 1],
  [DO_HIGH, 4],
];

export const wsrodNocnejCiszy: Song = {
  id: "wsrod-nocnej-ciszy",
  title: "Wśród nocnej ciszy",
  bpm: 80,
  beatsPerBar: 4,
  notes: buildNotes([...PHRASE, ...PHRASE, ...REFRAIN, ...REFRAIN]),
};
