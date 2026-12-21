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

export function targetPitches(rule: MatchRule, target: number): number[] {
  if (rule === "exact") return [target];
  const keys: number[] = [];
  for (let pitch = DEFAULT_LOW; pitch <= DEFAULT_HIGH; pitch += 1) {
    if (matches(rule, target, pitch)) keys.push(pitch);
  }
  return keys;
}
