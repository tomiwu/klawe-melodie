// One game of the mode "Posłuchaj". It joins the pure schedule of
// `listen-mode` to a clock and to a MIDI sink (the Roland or the synth).
// No DOM. The blocks and the sound use the same song time.
import { blockFinger, createHandGuide, type HandCue } from "../hand/guide";
import type { MidiSink } from "../midi/types";
import type { GameScene } from "../render/blocks";
import type { Song } from "../songs/types";
import {
  LOOKAHEAD_MS,
  buildSchedule,
  endMs,
  songBeatAt,
  startsNote,
  stopMessages,
  takeDue,
  type ListenOptions,
  type TimedMessage,
} from "./listen-mode";
import { MAX_FRAME_MS, type Game } from "./session";
import { songSeconds, toFallingNotes } from "./wait-mode";

export interface ListenSessionOptions extends ListenOptions {
  hints?: boolean;
  // Show the finger of the current note (issue 34).
  handView?: boolean;
}

export function createListenSession(
  song: Song,
  options: ListenSessionOptions,
  // The sink is asked again for every send: the output can change.
  sink: () => MidiSink,
  onDone: () => void,
): Game {
  const notes = toFallingNotes(song);
  const guide = options.handView === true ? createHandGuide(song) : null;
  const schedule = buildSchedule(song, options);
  const lastMs = endMs(schedule);
  let songMs = 0;
  let cursor = 0;
  let started = 0;
  let previousMs: number | null = null;
  // Time stamp of the last message that was sent. A stop comes after it.
  let lastStamp = 0;
  let over = false;
  let stopped = false;

  const sendAll = (messages: TimedMessage[], nowMs: number): void => {
    for (const message of messages) {
      lastStamp = nowMs + (message.atMs - songMs);
      sink().send(message.data, lastStamp);
      if (startsNote(message)) started += 1;
    }
  };

  // The note that sounds now. Before the first note: the first note.
  const current = (): number => Math.max(started - 1, 0);
  const hand = (): HandCue | null => guide?.cue(current()) ?? null;

  const finish = (): void => {
    if (over || cursor < schedule.length || songMs < lastMs) return;
    over = true;
    onDone();
  };

  const advanceTo = (nowMs: number): void => {
    const delta = previousMs === null ? 0 : nowMs - previousMs;
    previousMs = nowMs;
    if (over) return;
    songMs += Math.min(Math.max(delta, 0), MAX_FRAME_MS);
    const next = takeDue(schedule, cursor, songMs + LOOKAHEAD_MS);
    cursor = next.cursor;
    sendAll(next.due, nowMs);
    finish();
  };

  return {
    onNote: () => undefined,
    frame: (nowMs) => {
      advanceTo(nowMs);
      return {
        notes,
        songSec: songSeconds(song, songBeatAt(song, options.speed, songMs)),
        hints: options.hints ?? false,
        large: false,
        shake: null,
        pads: { pulse: [], cues: [], flashOnStart: true },
        finger: blockFinger(hand()),
      } satisfies GameScene;
    },
    targets: () => [],
    index: () => started,
    hand,
    tick: advanceTo,
    stop: () => {
      if (stopped) return;
      stopped = true;
      over = true;
      for (const data of stopMessages(schedule, cursor, options.channel)) {
        sink().send(data, lastStamp);
      }
    },
  };
}
