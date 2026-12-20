import type { Id } from "./session";

export type Expected = { pitch: number } & Partial<Id>;
export type ScorePrior = readonly Expected[];
export const PRIOR_BONUS = 0.05;

export function priorBonus(
  prior: ScorePrior | undefined,
  pitch: number,
  id: Id,
  distanceW: number,
  reach: number,
) {
  if (!prior || distanceW > reach) return 0;
  const hit = prior.some(
    (e) =>
      e.pitch === pitch &&
      (e.side === undefined || e.side === id.side) &&
      e.finger === id.finger,
  );
  return hit ? PRIOR_BONUS : 0;
}

const FINGERS = [1, 2, 3, 4, 5] as const;

export function expectedFrom(cue: {
  pitch: number;
  hand: Id["side"] | null;
  finger: number | null;
}): Expected {
  const finger = FINGERS.find((f) => f === cue.finger);
  return {
    pitch: cue.pitch,
    ...(cue.hand && { side: cue.hand }),
    ...(finger && { finger }),
  };
}
