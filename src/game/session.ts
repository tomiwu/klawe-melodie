import type { NoteEvent } from "../input/bus";
import type { GameScene, Shake } from "../render/blocks";
import type { FingeringMethod } from "../settings";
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

export const MAX_FRAME_MS = 100;

interface SessionOptions {
  speed: number;
  hints: boolean;
  rule: MatchRule;
  handView?: boolean;
  fingering?: FingeringMethod;
}

export interface Game {
  onNote: (event: NoteEvent, nowMs: number) => void;
  frame: (nowMs: number) => GameScene;
  targets: () => number[];
  index: () => number;
  hand: () => HandCue | null;
  wrong: () => number;
  tick: (nowMs: number) => void;
  stop: () => void;
}

export function createWaitSession(
  song: Song,
  options: SessionOptions,
  onDone: () => void,
): Game {
  const notes = toFallingNotes(song);
  const guide =
    options.handView === true ? createHandGuide(song, options.fingering) : null;
  let state: WaitState = startWait(song);
  let shake: Shake | null = null;
  let lastMs: number | null = null;
  let cues: readonly PadCue[] = [];
  let wrong = 0;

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
      if (!wasOver) wrong += 1;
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
    wrong: () => wrong,
    tick: () => undefined,
    stop: () => undefined,
  };
}
