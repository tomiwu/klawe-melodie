import type { FallingNote } from "./layout";

export const FLASH_MS = 200;
export const PULSE_PERIOD_MS = 800;

const MS_PER_SECOND = 1000;
const FULL_TURN = Math.PI * 2;

export interface PadCue {
  pitch: number;
  kind: "hit" | "wrong";
  startMs: number;
}

export interface PadFeedback {
  pulse: readonly number[];
  cues: readonly PadCue[];
  flashOnStart: boolean;
}

export const NO_FEEDBACK: PadFeedback = {
  pulse: [],
  cues: [],
  flashOnStart: false,
};

export interface PadEffect {
  glow: boolean;
  flash: number;
  pulse: number;
  wrong: number;
}

export type PadEffects = ReadonlyMap<number, PadEffect>;

export function flashLevel(ageMs: number): number {
  if (ageMs < 0 || ageMs >= FLASH_MS) return 0;
  return 1 - ageMs / FLASH_MS;
}

export function pulseLevel(nowMs: number): number {
  return 0.5 + 0.5 * Math.sin((FULL_TURN * nowMs) / PULSE_PERIOD_MS);
}

export function pruneCues(
  cues: readonly PadCue[],
  nowMs: number,
): readonly PadCue[] {
  return cues.filter((cue) => nowMs - cue.startMs < FLASH_MS);
}

type Effects = Map<number, PadEffect>;

function effectOf(effects: Effects, pitch: number): PadEffect {
  const found = effects.get(pitch);
  if (found) return found;
  const created = { glow: false, flash: 0, pulse: 0, wrong: 0 };
  effects.set(pitch, created);
  return created;
}

function addNote(
  effects: Effects,
  note: FallingNote,
  songSec: number,
  flashOnStart: boolean,
): void {
  const age = songSec - note.startSec;
  if (age < 0 || age >= note.durationSec) return;
  const effect = effectOf(effects, note.pitch);
  effect.glow = true;
  if (flashOnStart) {
    effect.flash = Math.max(effect.flash, flashLevel(age * MS_PER_SECOND));
  }
}

function addCue(effects: Effects, cue: PadCue, nowMs: number): void {
  const effect = effectOf(effects, cue.pitch);
  const level = flashLevel(nowMs - cue.startMs);
  if (cue.kind === "wrong") effect.wrong = Math.max(effect.wrong, level);
  else effect.flash = Math.max(effect.flash, level);
}

export function padEffects(
  notes: readonly FallingNote[],
  songSec: number,
  feedback: PadFeedback,
  nowMs: number,
): PadEffects {
  const effects: Effects = new Map();
  for (const note of notes) {
    addNote(effects, note, songSec, feedback.flashOnStart);
  }
  for (const cue of feedback.cues) addCue(effects, cue, nowMs);
  for (const pitch of feedback.pulse) {
    effectOf(effects, pitch).pulse = pulseLevel(nowMs);
  }
  return effects;
}
