// The hand guide of one song (issue 34). Pure code.
// The app shows the finger that should play. MIDI tells only the key, so the
// app never checks the finger.
import type { BlockFinger } from "../render/blocks";
import type { Song } from "../songs/types";
import { planHand, type HandStep } from "./positions";

// What the hand view shows for the current note.
export interface HandCue extends HandStep {
  // Index of the note in the song.
  index: number;
  pitch: number;
}

export interface HandGuide {
  // The cue of the note at `index`, or null when there is no such note.
  cue: (index: number) => HandCue | null;
}

export function createHandGuide(song: Song): HandGuide {
  const plan = planHand(song.notes.map((note) => note.pitch));
  return {
    cue: (index) => {
      const note = song.notes[index];
      const step = plan[index];
      if (note === undefined || step === undefined) return null;
      return { index, pitch: note.pitch, ...step };
    },
  };
}

// The badge on the falling block of the current note.
export function blockFinger(cue: HandCue | null): BlockFinger | null {
  if (cue === null || cue.finger === null) return null;
  return { index: cue.index, number: cue.finger };
}
