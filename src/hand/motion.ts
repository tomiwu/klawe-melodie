// Motion of the hand in the hand view (issue 34). Pure code.
// The pose eases toward the cue: the hand slides to a new position and the
// finger of the current note goes down onto its key.
import type { HandCue } from "./guide";
import { handX } from "./layout";

// Time constants of the easing, in ms. The slide is slower than the press.
const SLIDE_TAU_MS = 140;
const PRESS_TAU_MS = 60;

const FINGERS = 5;

export interface HandPose {
  // The x of the thumb, in white-key units.
  x: number;
  // How far each finger is down, from 0 (up) to 1 (on the key).
  down: readonly number[];
  // Index of the note of the last cue. -1 before the first one.
  index: number;
}

export function initialPose(cue: HandCue | null): HandPose {
  return {
    x: handX(cue?.position ?? 0),
    down: Array.from({ length: FINGERS }, () => 0),
    index: cue?.index ?? -1,
  };
}

// The share of the distance that one step covers.
function share(stepMs: number, tauMs: number): number {
  return 1 - Math.exp(-stepMs / tauMs);
}

function ease(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

// A new note starts a new press: the finger of that note starts from up.
function released(pose: HandPose, cue: HandCue | null): readonly number[] {
  if (cue === null || cue.index === pose.index) return pose.down;
  return pose.down.map((value, at) => (at + 1 === cue.finger ? 0 : value));
}

export function stepPose(
  pose: HandPose,
  cue: HandCue | null,
  stepMs: number,
): HandPose {
  const step = Math.max(stepMs, 0);
  const slide = share(step, SLIDE_TAU_MS);
  const press = share(step, PRESS_TAU_MS);
  const target = cue === null ? pose.x : handX(cue.position);
  const down = released(pose, cue).map((value, at) =>
    ease(value, cue?.finger === at + 1 ? 1 : 0, press),
  );
  return {
    x: ease(pose.x, target, slide),
    down,
    index: cue?.index ?? pose.index,
  };
}
