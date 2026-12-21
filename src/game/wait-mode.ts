import type { FallingNote } from "../render/layout";
import type { Song, SongNote } from "../songs/types";
import { matches, type MatchRule } from "./match";
import { msToBeats } from "./timeline";

export const LEAD_IN_BEATS = 3;

const SECONDS_PER_MINUTE = 60;

export interface WaitState {
  readonly song: Song;
  readonly index: number;
  readonly beat: number;
}

type Outcome = "accepted" | "wrong" | "done";

interface PressResult {
  readonly state: WaitState;
  readonly outcome: Outcome;
}

export function startWait(song: Song): WaitState {
  const first = song.notes[0]?.start ?? 0;
  return { song, index: 0, beat: first - LEAD_IN_BEATS };
}

export function currentNote(state: WaitState): SongNote | null {
  return state.song.notes[state.index] ?? null;
}

export function isDone(state: WaitState): boolean {
  return currentNote(state) === null;
}

export function isWaiting(state: WaitState): boolean {
  const note = currentNote(state);
  return note !== null && state.beat >= note.start;
}

export function advance(
  state: WaitState,
  deltaMs: number,
  speedPercent: number,
): WaitState {
  const note = currentNote(state);
  if (note === null) return state;
  const beat = state.beat + msToBeats(deltaMs, state.song.bpm, speedPercent);
  return { ...state, beat: Math.min(beat, note.start) };
}

export function press(
  state: WaitState,
  pitch: number,
  rule: MatchRule = "exact",
): PressResult {
  const note = currentNote(state);
  if (note === null) return { state, outcome: "done" };
  if (!matches(rule, note.pitch, pitch)) return { state, outcome: "wrong" };
  const next = { ...state, index: state.index + 1 };
  return { state: next, outcome: isDone(next) ? "done" : "accepted" };
}

export function songSeconds(song: Song, beats: number): number {
  return (beats * SECONDS_PER_MINUTE) / song.bpm;
}

export function toFallingNotes(song: Song): FallingNote[] {
  return song.notes.map((note) => ({
    pitch: note.pitch,
    startSec: songSeconds(song, note.start),
    durationSec: songSeconds(song, note.length),
  }));
}
