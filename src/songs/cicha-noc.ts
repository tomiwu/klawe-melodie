import {
  DO,
  DO_HIGH,
  FA,
  FA_HIGH,
  LA,
  MI,
  MI_HIGH,
  RE,
  RE_HIGH,
  REST,
  SI,
  SOL,
  buildNotes,
  type Step,
} from "./build";
import type { Song } from "./types";

// Cicha noc (Stille Nacht, Franz Xaver Gruber 1818), C major, 6/8. One beat is a quarter note,
// so one bar is 3 beats: a dotted quarter is 1.5, an eighth is 0.5, a sixteenth is 0.25.
// Source (public domain melody): soprano line of "Stille Nacht", ed. Eusebius Mandyczewski,
// Volksliederbuch für gemischten Chor, Leipzig 1915 (engraving: Wikimedia Commons,
// File:Stille Nacht (Mandyczewski).svg). Cross-checked against the CC0 MIDI
// File:Stille Nacht, heilige Nacht.mid (Wikimedia Commons): same pitches and rhythm in bars 1-9.
// The Polish text uses the same melody. See docs/song-sources.md.
// Solfege (do = C4 = 60, high do = C5 = 72):
//   1-2. Cicha noc, święta noc:   sol. la sol | mi.   (two times)
//   3-4. pokój niesie ludziom wszem:   re' re'  si. | do' do'  sol.
//   5-6. a u żłóbka Matka Święta:   la la do'.si la | sol. la sol | mi.
//   7-8. czuwa sama dla dzieciątka:   la la do'.si la | sol. la sol | mi.
//   9-10. snu kolebką:   re' re' fa'.re' si | do'. mi'  (end of the phrase)
//   11-12. last line:   do' sol mi sol fa re | do..
const BAR_A: Step[] = [
  [SOL, 0.75],
  [LA, 0.25],
  [SOL, 0.5],
  [MI, 1.5],
];
const BAR_B: Step[] = [
  [LA, 1],
  [LA, 0.5],
  [DO_HIGH, 0.75],
  [SI, 0.25],
  [LA, 0.5],
];

export const cichaNoc: Song = {
  id: "cicha-noc",
  title: "Cicha noc",
  bpm: 80,
  beatsPerBar: 3,
  notes: buildNotes([
    ...BAR_A,
    ...BAR_A,
    [RE_HIGH, 1],
    [RE_HIGH, 0.5],
    [SI, 1.5],
    [DO_HIGH, 1],
    [DO_HIGH, 0.5],
    [SOL, 1.5],
    ...BAR_B,
    ...BAR_A,
    ...BAR_B,
    ...BAR_A,
    [RE_HIGH, 1],
    [RE_HIGH, 0.5],
    [FA_HIGH, 0.75],
    [RE_HIGH, 0.25],
    [SI, 0.5],
    [DO_HIGH, 1.5],
    [MI_HIGH, 1],
    [REST, 0.5],
    [DO_HIGH, 0.5],
    [SOL, 0.5],
    [MI, 0.5],
    [SOL, 0.5],
    [FA, 0.5],
    [RE, 0.5],
    [DO, 2.5],
    [REST, 0.5],
  ]),
};
