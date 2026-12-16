import type { BlockFinger } from "../render/blocks";
import type { Song } from "../songs/types";
import { planHand, type HandStep } from "./positions";

export interface HandCue extends HandStep {
  index: number;
  pitch: number;
}

interface HandGuide {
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

export function blockFinger(cue: HandCue | null): BlockFinger | null {
  if (cue === null || cue.finger === null) return null;
  return { index: cue.index, number: cue.finger };
}
