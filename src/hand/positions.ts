// Hand positions of the right hand (issue 34). Pure code.
// A position is the group of white keys that the five fingers cover.
// Finger 1 is the thumb, finger 5 is the pinky.

export interface HandPosition {
  readonly name: string;
  // MIDI pitch under each finger. Index 0 is finger 1.
  readonly keys: readonly number[];
}

export const POSITIONS: readonly HandPosition[] = [
  { name: "P1", keys: [60, 62, 64, 65, 67] },
  { name: "P2", keys: [67, 69, 71, 72, 74] },
  { name: "P3", keys: [72, 74, 76, 77, 79] },
  { name: "P4", keys: [79, 81, 83, 84] },
];

// Where the hand is and which finger plays the note. The finger is null when
// the key is in no position, for example a black key.
export interface HandStep {
  position: number;
  finger: number | null;
}

// The finger (1 to 5) of a key in a position, or null.
export function fingerOf(position: number, pitch: number): number | null {
  const index = POSITIONS[position]?.keys.indexOf(pitch) ?? -1;
  return index === -1 ? null : index + 1;
}

function positionsWith(pitch: number): number[] {
  return POSITIONS.flatMap((position, index) =>
    position.keys.includes(pitch) ? [index] : [],
  );
}

function nearest(candidates: readonly number[], from: number): number {
  return candidates.reduce((best, next) =>
    Math.abs(next - from) < Math.abs(best - from) ? next : best,
  );
}

// Keep the current position when it holds the note. Else take the nearest
// position that holds it (the lower one when two are as near). The first note
// takes the lowest position. A note that no position holds changes nothing.
export function choosePosition(current: number | null, pitch: number): number {
  // Before the first note the hand is "below" the lowest position.
  const here = current ?? -1;
  const candidates = positionsWith(pitch);
  if (candidates.length === 0) return Math.max(here, 0);
  if (candidates.includes(here)) return here;
  return nearest(candidates, here);
}

export function planHand(pitches: readonly number[]): HandStep[] {
  const steps: HandStep[] = [];
  let current: number | null = null;
  for (const pitch of pitches) {
    current = choosePosition(current, pitch);
    steps.push({ position: current, finger: fingerOf(current, pitch) });
  }
  return steps;
}
