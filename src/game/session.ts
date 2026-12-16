// One game of the mode "Poczekaj na mnie". It joins the pure rules of
// `wait-mode` to a clock and to the notes of the input bus. No DOM.
import type { NoteEvent } from "../input/bus";
import type { GameScene, Shake } from "../render/blocks";
import { blockFinger, createHandGuide, type HandCue } from "../hand/guide";
import { pruneCues, type PadCue } from "../render/pads";
import type { Song } from "../songs/types";
import { targetPitches, type MatchRule } from "./match";
import {
  advance,
  currentNote,
  isDone,
  isWaiting,
  press,
  songSeconds,
  startWait,
  toFallingNotes,
  type WaitState,
} from "./wait-mode";

// One frame moves the song time by this much at most. A tab in the
// background can pause the frames, and the blocks must not jump afterwards.
export const MAX_FRAME_MS = 100;

export interface SessionOptions {
  // Percent of the song tempo.
  speed: number;
  hints: boolean;
  // What counts as a right key.
  rule: MatchRule;
  // Show the finger of the current note (issue 34).
  handView?: boolean;
}

// What the app needs from the game of any mode.
export interface Game {
  // A note from the input bus at the wall clock time `nowMs`.
  onNote: (event: NoteEvent, nowMs: number) => void;
  // Move the song time to `nowMs` and give the scene to draw.
  frame: (nowMs: number) => GameScene;
  // The keys that are right for the next note. Empty when the song is over.
  targets: () => number[];
  // Index of the current note. A test hook.
  index: () => number;
  // The hand cue of the current note. Null when the hand view is off or the
  // song is over.
  hand: () => HandCue | null;
  // The app calls this on a timer, also when no frame is drawn.
  tick: (nowMs: number) => void;
  // The screen is left: end every sound that the game started.
  stop: () => void;
}

export function createWaitSession(
  song: Song,
  options: SessionOptions,
  onDone: () => void,
): Game {
  const notes = toFallingNotes(song);
  const guide = options.handView === true ? createHandGuide(song) : null;
  let state: WaitState = startWait(song);
  let shake: Shake | null = null;
  let lastMs: number | null = null;
  // Flashes of the pads after a key. They use the wall clock only.
  let cues: readonly PadCue[] = [];

  const targets = (): number[] => {
    const note = currentNote(state);
    return note === null ? [] : targetPitches(options.rule, note.pitch);
  };

  const hand = (): HandCue | null => guide?.cue(state.index) ?? null;

  const handleNoteOn = (pitch: number, nowMs: number): void => {
    const wasOver = isDone(state);
    const result = press(state, pitch, options.rule);
    if (!wasOver) {
      const kind = result.outcome === "wrong" ? "wrong" : "hit";
      cues = [...cues, { pitch, kind, startMs: nowMs }];
    }
    if (result.outcome === "wrong") {
      shake = { index: state.index, startMs: nowMs };
    }
    state = result.state;
    if (result.outcome === "done" && !wasOver) onDone();
  };

  return {
    onNote: (event, nowMs) => {
      if (event.type === "noteOn") handleNoteOn(event.note, nowMs);
    },
    frame: (nowMs) => {
      const delta = lastMs === null ? 0 : nowMs - lastMs;
      lastMs = nowMs;
      const step = Math.min(Math.max(delta, 0), MAX_FRAME_MS);
      state = advance(state, step, options.speed);
      cues = pruneCues(cues, nowMs);
      return {
        notes,
        songSec: songSeconds(song, state.beat),
        hints: options.hints,
        large: options.rule === "colour",
        shake,
        pads: {
          pulse: isWaiting(state) ? targets() : [],
          cues,
          flashOnStart: false,
        },
        finger: blockFinger(hand()),
      };
    },
    targets,
    index: () => state.index,
    hand,
    tick: () => undefined,
    stop: () => undefined,
  };
}
