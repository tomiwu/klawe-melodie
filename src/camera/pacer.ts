export const TARGET_INTERVAL_MS = 100;
export const MAX_INTERVAL_MS = 500;
const MAX_LOAD = 0.5;
const SMOOTHING = 0.3;

export interface Pacer {
  record: (durationMs: number) => void;
  interval: () => number;
}

function intervalFor(averageMs: number): number {
  const wanted = Math.round(averageMs / MAX_LOAD);
  return Math.min(MAX_INTERVAL_MS, Math.max(TARGET_INTERVAL_MS, wanted));
}

export function createPacer(): Pacer {
  let average: number | null = null;
  return {
    record: (durationMs) => {
      if (!Number.isFinite(durationMs) || durationMs < 0) return;
      average =
        average === null
          ? durationMs
          : average + SMOOTHING * (durationMs - average);
    },
    interval: () => intervalFor(average ?? 0),
  };
}
