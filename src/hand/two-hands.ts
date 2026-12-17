import { WHITE_PITCHES } from "./layout";
import { planStates } from "./planner";
import type { HandStep } from "./positions";

export const HAND_KEYS = 5;
const WINDOW_KEYS = HAND_KEYS * 2;
const WINDOWS = WHITE_PITCHES.length - WINDOW_KEYS + 1;

function windowsWith(white: number): number[] {
  return Array.from({ length: WINDOWS }, (_, start) => start).filter(
    (start) => white >= start && white < start + WINDOW_KEYS,
  );
}

function centreRank(whites: readonly number[]): (window: number) => number {
  const known = whites.filter((white) => white >= 0);
  const middle = (Math.min(...known) + Math.max(...known)) / 2;
  return (window) => Math.abs(window + (WINDOW_KEYS - 1) / 2 - middle);
}

function thumbPitch(white: number): number {
  return WHITE_PITCHES[white] ?? 60;
}

function stepOf(window: number, pitch: number): HandStep {
  const white = WHITE_PITCHES.indexOf(pitch);
  const offset = white - window;
  if (white === -1 || offset < 0 || offset >= WINDOW_KEYS)
    return { position: window, finger: null, hand: null, thumb: pitch };
  if (offset < HAND_KEYS)
    return {
      position: window,
      finger: HAND_KEYS - offset,
      hand: "L",
      thumb: thumbPitch(window + HAND_KEYS - 1),
    };
  return {
    position: window,
    finger: offset - HAND_KEYS + 1,
    hand: "R",
    thumb: thumbPitch(window + HAND_KEYS),
  };
}

export function planTwoHands(pitches: readonly number[]): HandStep[] {
  const whites = pitches.map((pitch) => WHITE_PITCHES.indexOf(pitch));
  const states = planStates({
    allowed: whites.map(windowsWith),
    count: WINDOWS,
    rank: whites.some((white) => white >= 0) ? centreRank(whites) : () => 0,
  });
  return states.map((window, index) => stepOf(window, pitches[index] ?? 0));
}
