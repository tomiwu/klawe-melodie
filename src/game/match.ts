// Match rules of the waiting modes (PRD 4.3, D9). Pure code.
// "exact": only the target pitch is right (Poczekaj na mnie).
// "colour": the same key colour in any octave is right (Znajdź kolor).
// A white key has its own colour per pitch class. All black keys share one.
import { isBlackKey } from "../notes/colours";
import { DEFAULT_HIGH, DEFAULT_LOW } from "../render/layout";

export type MatchRule = "exact" | "colour";

const OCTAVE = 12;

function samePitchClass(a: number, b: number): boolean {
  return (a - b) % OCTAVE === 0;
}

function sameColour(target: number, pitch: number): boolean {
  if (isBlackKey(target)) return isBlackKey(pitch);
  return samePitchClass(target, pitch);
}

export function matches(
  rule: MatchRule,
  target: number,
  pitch: number,
): boolean {
  return rule === "exact" ? target === pitch : sameColour(target, pitch);
}

// The keys of the on-screen keyboard that the rule accepts for the target.
export function targetPitches(rule: MatchRule, target: number): number[] {
  if (rule === "exact") return [target];
  const keys: number[] = [];
  for (let pitch = DEFAULT_LOW; pitch <= DEFAULT_HIGH; pitch += 1) {
    if (matches(rule, target, pitch)) keys.push(pitch);
  }
  return keys;
}
