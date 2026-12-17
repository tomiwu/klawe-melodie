import type { Hand } from "../songs/types";
import { planStates } from "./planner";

interface HandPosition {
  readonly name: string;
  readonly keys: readonly number[];
}

export const POSITIONS: readonly HandPosition[] = [
  { name: "P1", keys: [60, 62, 64, 65, 67] },
  { name: "P2", keys: [67, 69, 71, 72, 74] },
  { name: "P3", keys: [72, 74, 76, 77, 79] },
  { name: "P4", keys: [79, 81, 83, 84] },
  { name: "P5", keys: [64, 65, 67, 69, 71] },
];

export interface HandStep {
  position: number;
  finger: number | null;
  hand: Hand | null;
  thumb: number;
}

export function fingerOf(position: number, pitch: number): number | null {
  const index = POSITIONS[position]?.keys.indexOf(pitch) ?? -1;
  return index === -1 ? null : index + 1;
}

function positionsWith(pitch: number): number[] {
  return POSITIONS.flatMap((position, index) =>
    position.keys.includes(pitch) ? [index] : [],
  );
}

function firstFingerRank(first: number | undefined): (state: number) => number {
  return (state) =>
    first !== undefined && fingerOf(state, first) === 5 ? 1 : 0;
}

function stepOf(position: number, pitch: number): HandStep {
  return {
    position,
    finger: fingerOf(position, pitch),
    hand: null,
    thumb: POSITIONS[position]?.keys[0] ?? 60,
  };
}

export function planHand(pitches: readonly number[]): HandStep[] {
  const states = planStates({
    allowed: pitches.map(positionsWith),
    count: POSITIONS.length,
    rank: firstFingerRank(pitches[0]),
  });
  return states.map((state, index) => stepOf(state, pitches[index] ?? 0));
}
