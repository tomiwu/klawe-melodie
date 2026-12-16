interface HandPosition {
  readonly name: string;
  readonly keys: readonly number[];
}

export const POSITIONS: readonly HandPosition[] = [
  { name: "P1", keys: [60, 62, 64, 65, 67] },
  { name: "P2", keys: [67, 69, 71, 72, 74] },
  { name: "P3", keys: [72, 74, 76, 77, 79] },
  { name: "P4", keys: [79, 81, 83, 84] },
];

export interface HandStep {
  position: number;
  finger: number | null;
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

function nearest(candidates: readonly number[], from: number): number {
  return candidates.reduce((best, next) =>
    Math.abs(next - from) < Math.abs(best - from) ? next : best,
  );
}

export function choosePosition(current: number | null, pitch: number): number {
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
