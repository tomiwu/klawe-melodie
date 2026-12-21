import { recordingFromNotes, type Recording } from "../../src/midi/recording";
import type { Song } from "../../src/songs/types";

const MS_PER_MINUTE = 60_000;
const HELD = 0.9;

export function songRecording(name: string, song: Song, shift = 0): Recording {
  const msPerBeat = MS_PER_MINUTE / song.bpm;
  return recordingFromNotes(
    name,
    song.notes.map((note) => ({
      note: note.pitch + shift,
      start: Math.round(note.start * msPerBeat),
      duration: Math.round(note.length * msPerBeat * HELD),
    })),
  );
}
