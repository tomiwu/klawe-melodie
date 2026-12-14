import { recordingFromNotes, type Recording } from "../../src/midi/recording";
import type { Song } from "../../src/songs/types";

const MS_PER_MINUTE = 60_000;
// The key is held for 90 % of the note, so two notes never touch.
const HELD = 0.9;

// The recording of a child who plays every note of the song right,
// at the tempo of the song. The fixtures are made with this function.
// `shift` moves every pitch by that many semitones (-12: one octave lower).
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
