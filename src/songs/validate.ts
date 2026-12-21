import type { Song, SongNote } from "./types";

interface FingerEntry {
  readonly hand: string;
  readonly finger: number;
}

type SongInput = Omit<Song, "fingering"> & {
  readonly fingering?: readonly FingerEntry[];
};

const MIN_PITCH = 60;
const MAX_PITCH = 84;
const MIN_BPM = 40;
const MAX_BPM = 200;

const n = String;

export const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function idErrors(id: string): string[] {
  return ID_PATTERN.test(id) ? [] : [`id "${id}" is not kebab-case ASCII`];
}

function bpmErrors(bpm: number): string[] {
  return bpm >= MIN_BPM && bpm <= MAX_BPM
    ? []
    : [`bpm ${n(bpm)} is outside ${n(MIN_BPM)}-${n(MAX_BPM)}`];
}

function barErrors(beatsPerBar: number): string[] {
  return Number.isInteger(beatsPerBar) && beatsPerBar >= 1
    ? []
    : [`beatsPerBar ${n(beatsPerBar)} is not a positive integer`];
}

function headerErrors(song: SongInput): string[] {
  return [
    ...idErrors(song.id),
    ...bpmErrors(song.bpm),
    ...barErrors(song.beatsPerBar),
  ];
}

function noteErrors(note: SongNote, index: number): string[] {
  const errors: string[] = [];
  if (!(note.pitch >= MIN_PITCH && note.pitch <= MAX_PITCH))
    errors.push(
      `note ${n(index)}: pitch ${n(note.pitch)} is outside ${n(MIN_PITCH)}-${n(MAX_PITCH)}`,
    );
  if (!(note.length > 0))
    errors.push(`note ${n(index)}: length ${n(note.length)} is not above 0`);
  return errors;
}

function pairErrors(prev: SongNote, note: SongNote, index: number): string[] {
  if (note.start < prev.start)
    return [
      `note ${n(index)}: start ${n(note.start)} is before the previous start ${n(prev.start)}`,
    ];
  const prevEnd = prev.start + prev.length;
  if (note.start < prevEnd)
    return [
      `note ${n(index)}: start ${n(note.start)} overlaps the previous note that ends at ${n(prevEnd)}`,
    ];
  return [];
}

function orderErrors(notes: readonly SongNote[]): string[] {
  return notes.flatMap((note, i) => {
    const prev = notes[i - 1];
    return prev === undefined ? [] : pairErrors(prev, note, i);
  });
}

const MIN_FINGER = 1;
const MAX_FINGER = 5;

function handErrors(entry: FingerEntry, index: number): string[] {
  const { hand } = entry;
  return hand === "L" || hand === "R"
    ? []
    : [`fingering ${n(index)}: hand "${hand}" is not L or R`];
}

function isFinger(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_FINGER && value <= MAX_FINGER;
}

function fingerErrors(entry: FingerEntry, index: number): string[] {
  const finger = isFinger(entry.finger)
    ? []
    : [
        `fingering ${n(index)}: finger ${n(entry.finger)} is not a whole number from ${n(MIN_FINGER)} to ${n(MAX_FINGER)}`,
      ];
  return [...handErrors(entry, index), ...finger];
}

function fingeringErrors(song: SongInput): string[] {
  const { fingering } = song;
  if (fingering === undefined) return [];
  if (fingering.length !== song.notes.length)
    return [
      `fingering has ${n(fingering.length)} entries but the song has ${n(song.notes.length)} notes`,
    ];
  return fingering.flatMap(fingerErrors);
}

export function validateSong(song: SongInput): string[] {
  if (song.notes.length === 0)
    return [...headerErrors(song), "the song has no notes"];
  return [
    ...headerErrors(song),
    ...song.notes.flatMap(noteErrors),
    ...orderErrors(song.notes),
    ...fingeringErrors(song),
  ];
}
