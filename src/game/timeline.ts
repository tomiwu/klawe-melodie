export const MIN_SPEED_PERCENT = 25;
export const MAX_SPEED_PERCENT = 100;

const MS_PER_MINUTE = 60_000;

function clampSpeed(speedPercent: number): number {
  return Math.min(MAX_SPEED_PERCENT, Math.max(MIN_SPEED_PERCENT, speedPercent));
}

function msPerBeat(bpm: number, speedPercent: number): number {
  return MS_PER_MINUTE / (bpm * (clampSpeed(speedPercent) / 100));
}

export function beatsToMs(
  beats: number,
  bpm: number,
  speedPercent: number,
): number {
  return beats * msPerBeat(bpm, speedPercent);
}

export function msToBeats(
  ms: number,
  bpm: number,
  speedPercent: number,
): number {
  return ms / msPerBeat(bpm, speedPercent);
}
