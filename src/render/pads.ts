// Feedback of the target pads (issue 30). Pure code: it turns the song clock,
// the frame time and the cues of the game into one effect per pad.
// It never changes the time of a note or of a MIDI message.
import type { FallingNote } from "./layout";

// A flash is a bright pulse that fades in about this many milliseconds.
export const FLASH_MS = 200;
// The pad of a waiting key swells and fades with this period.
export const PULSE_PERIOD_MS = 800;

const MS_PER_SECOND = 1000;
const FULL_TURN = Math.PI * 2;

// A short flash that a key press started, in wall clock time.
// "hit": the right key. "wrong": a wrong key (red).
export interface PadCue {
  pitch: number;
  kind: "hit" | "wrong";
  startMs: number;
}

// What the game tells the renderer about the pads.
export interface PadFeedback {
  // Keys of the waiting note: their pads pulse until the right key comes.
  pulse: readonly number[];
  cues: readonly PadCue[];
  // True in "Posłuchaj": a pad flashes when its note starts (song clock).
  flashOnStart: boolean;
}

export const NO_FEEDBACK: PadFeedback = {
  pulse: [],
  cues: [],
  flashOnStart: false,
};

// How one pad looks. Levels go from 0 (off) to 1 (full).
export interface PadEffect {
  // The note of this pad is played now.
  glow: boolean;
  flash: number;
  pulse: number;
  wrong: number;
}

export type PadEffects = ReadonlyMap<number, PadEffect>;

// Level of a flash `ageMs` after its start: 1 at the start, 0 after FLASH_MS.
export function flashLevel(ageMs: number): number {
  if (ageMs < 0 || ageMs >= FLASH_MS) return 0;
  return 1 - ageMs / FLASH_MS;
}

export function pulseLevel(nowMs: number): number {
  return 0.5 + 0.5 * Math.sin((FULL_TURN * nowMs) / PULSE_PERIOD_MS);
}

// The cues that still show something at `nowMs`.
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

// The effect of every pad that has one. `songSec` is the song clock at speed
// 100 %, `nowMs` is the frame time.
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
