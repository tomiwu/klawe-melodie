import type { HandCue } from "./guide";
import { handX, thumbX } from "./layout";

const SLIDE_TAU_MS = 140;
const PRESS_TAU_MS = 60;

const FINGERS = 5;

export interface HandPose {
  x: number;
  down: readonly number[];
  index: number;
}

export function initialPose(cue: HandCue | null): HandPose {
  return {
    x: cue === null ? handX(0) : thumbX(cue.thumb),
    down: Array.from({ length: FINGERS }, () => 0),
    index: cue?.index ?? -1,
  };
}

function share(stepMs: number, tauMs: number): number {
  return 1 - Math.exp(-stepMs / tauMs);
}

function ease(from: number, to: number, amount: number): number {
  return from + (to - from) * amount;
}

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
  const target = cue === null ? pose.x : thumbX(cue.thumb);
  const down = released(pose, cue).map((value, at) =>
    ease(value, cue?.finger === at + 1 ? 1 : 0, press),
  );
  return {
    x: ease(pose.x, target, slide),
    down,
    index: cue?.index ?? pose.index,
  };
}
