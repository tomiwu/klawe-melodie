import {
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

// Lulajże, Jezuniu, traditional Polish carol, 3/4, first stanza, transposed to C major.
// Sources (public domain / CC0):
//   - Score: "Kolęda 42", Pastorałki i kolędy z melodyjami, M. M. Mioduszewski, Kraków 1843
//     (Wikimedia Commons: File:Lulajże, Jezuniu (1843).jpg, public domain). Checked: 3/4, four lines,
//     line 1 rhythm (quarter, two eighths, quarter), lines 2 and 4 end in the same way.
//   - Pitches and rhythm: CC0 MIDI "Lulajże, Jezuniu (kołysanka).mid" (Wikimedia Commons, Rabanus Flavus),
//     soprano line, written in D major, here transposed down 2 semitones to C major.
// The last note of each line is written as 1.5 beats plus a 0.5 beat rest (as in the MIDI).
// See docs/song-sources.md.
// Solfege (do = C4 = 60):
//   Lulajże Jezuniu moja perełko:    mi mi re mi | fa fa mi | re re mi fa | la sol.
//   Lulaj ulubione me pieścidełko:   mi mi re mi | fa fa mi | re sol. fa | fa mi.
//   Lulajże Jezuniu lulajże lulaj:   sol sol do' si | la la sol la sol | fa fa la | la sol.
//   A ty go Matuniu w płaczu utulaj: same as the second line.
const LINE_1: Step[] = [
  [MI, 1],
  [MI, 0.5],
  [RE, 0.5],
  [MI, 1],
  [FA, 1],
  [FA, 1],
  [MI, 1],
  [RE, 1],
  [RE, 1],
  [MI, 0.5],
  [FA, 0.5],
  [LA, 1],
  [SOL, 1.5],
  [REST, 0.5],
];
const LINE_2: Step[] = [
  [MI, 1],
  [MI, 0.5],
  [RE, 0.5],
  [MI, 1],
  [FA, 1],
  [FA, 1],
  [MI, 1],
  [RE, 1],
  [SOL, 1.5],
  [FA, 0.5],
  [FA, 1],
  [MI, 1.5],
  [REST, 0.5],
];
const LINE_3: Step[] = [
  [SOL, 1],
  [SOL, 1],
  [DO_HIGH, 0.5],
  [SI, 0.5],
  [LA, 1],
  [LA, 0.5],
  [SOL, 0.5],
  [LA, 0.5],
  [SOL, 0.5],
  [FA, 1],
  [FA, 1],
  [LA, 1],
  [LA, 1],
  [SOL, 1.5],
  [REST, 0.5],
];

export const lulajzeJezuniu: Song = {
  id: "lulajze-jezuniu",
  title: "Lulajże Jezuniu",
  bpm: 84,
  beatsPerBar: 3,
  notes: buildNotes([...LINE_1, ...LINE_2, ...LINE_3, ...LINE_2]),
};
