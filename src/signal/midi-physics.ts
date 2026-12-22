export const FIXED_ATTACK_SECONDS = 0.035;
export const ONSET_MS = 80;
export const STRIKE_WEIGHT = 0.12;
export const HARD_KNEE = 0.25;

const clamp = (low: number, high: number, value: number) =>
  Math.max(low, Math.min(high, value));

export function attackSeconds(velocity: number) {
  const v = clamp(1, 127, velocity);
  return clamp(0.012, 0.06, 0.035 * (1.45 - 0.9 * ((v - 1) / 126)));
}

export function attackFor(on: boolean, velocity: number | undefined) {
  return on && velocity !== undefined
    ? attackSeconds(velocity)
    : FIXED_ATTACK_SECONDS;
}

export function heightPull(weight: number) {
  return clamp(0, 1, weight / HARD_KNEE);
}

export function strikeWeight(
  on: boolean,
  velocity: number | undefined,
  offsetMs: number,
) {
  if (!on || velocity === undefined || Math.abs(offsetMs) > ONSET_MS) return 0;
  return (STRIKE_WEIGHT * clamp(1, 127, velocity)) / 127;
}
