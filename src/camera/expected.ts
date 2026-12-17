import type { HandCue } from "../hand/guide";
import type { Expected } from "./judge";

export function expectedOf(cue: HandCue | null): Expected | null {
  if (cue === null || cue.finger === null) return null;
  return { hand: cue.hand, finger: cue.finger };
}
