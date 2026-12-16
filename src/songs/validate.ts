import type { Song, SongNote } from "./types";

export const MIN_PITCH = 60;
export const MAX_PITCH = 84;
export const MIN_BPM = 40;
export const MAX_BPM = 200;

// The lint rule does not allow a number inside a template literal.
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

function headerErrors(song: Song): string[] {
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

// Returns a list of error texts. An empty list means the song is valid.
export function validateSong(song: Song): string[] {
  if (song.notes.length === 0)
    return [...headerErrors(song), "the song has no notes"];
  return [
    ...headerErrors(song),
    ...song.notes.flatMap(noteErrors),
    ...orderErrors(song.notes),
  ];
}
