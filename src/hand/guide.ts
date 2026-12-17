import type { BlockFinger } from "../render/blocks";
import type { Song } from "../songs/types";
import type { FingeringMethod } from "../settings";
import { planFingering } from "./fingering";
import type { HandStep } from "./positions";

export interface HandCue extends HandStep {
  index: number;
  pitch: number;
}

interface HandGuide {
  cue: (index: number) => HandCue | null;
}

export function createHandGuide(
  song: Song,
  method: FingeringMethod = "oneHand",
): HandGuide {
  const plan = planFingering(song, method) ?? [];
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
  const block = { index: cue.index, number: cue.finger };
  return cue.hand === null ? block : { ...block, hand: cue.hand };
}
