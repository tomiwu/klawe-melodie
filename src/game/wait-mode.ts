// Rules of the mode "Poczekaj na mnie" (PRD 4.3, D6, D13). Pure code.
// The song time runs until the current note reaches the hit line, then it
// stops. A Note On with the exact pitch accepts the note and time runs again.
import type { FallingNote } from "../render/layout";
import type { Song, SongNote } from "../songs/types";
import { matches, type MatchRule } from "./match";
import { msToBeats } from "./timeline";

// The song time starts this many beats before the first note,
// so the first block falls into view.
export const LEAD_IN_BEATS = 3;

const SECONDS_PER_MINUTE = 60;

export interface WaitState {
  readonly song: Song;
  // Index of the current note. Equal to the note count when the song is over.
  readonly index: number;
  // Song time in beats from the song start.
  readonly beat: number;
}

// "accepted": the note was right, more notes follow.
// "wrong": another pitch. The state does not change.
// "done": the last note was accepted, or the song was already over.
export type Outcome = "accepted" | "wrong" | "done";

export interface PressResult {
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

// True when the current note is at the hit line and the song time stands.
export function isWaiting(state: WaitState): boolean {
  const note = currentNote(state);
  return note !== null && state.beat >= note.start;
}

// Run the song time for `deltaMs` of wall time at the speed (25-100 %).
// The time never goes past the start of the current note.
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

// The rule decides what is right. With "exact" another octave is wrong; with
// "colour" the same key colour in any octave is right. A press a little
// before the block reaches the hit line also counts, so a child who is early
// is not told "wrong".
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

// Song time in seconds at 100 % speed, as the renderer counts it.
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
