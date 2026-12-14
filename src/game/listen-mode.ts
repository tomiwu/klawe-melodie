// Rules of the mode "Posłuchaj" (PRD 4.3, D17, D18). Pure code.
// The app plays the song on the MIDI output. This module builds the list of
// timed MIDI messages. The session sends them a little ahead of time.
import {
  allNotesOffBytes,
  noteOffBytes,
  noteOnBytes,
  programChangeBytes,
} from "../midi/output";
import type { Song, SongNote } from "../songs/types";
import { beatsToMs, msToBeats } from "./timeline";
import { LEAD_IN_BEATS } from "./wait-mode";

// The session sends the messages that are due in this window ahead of now.
// The Web MIDI timestamp argument puts each one at its exact time.
export const LOOKAHEAD_MS = 100;

const STATUS_MASK = 0xf0;
const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const PROGRAM_CHANGE = 0xc0;

export interface ListenOptions {
  // Percent of the song tempo.
  speed: number;
  // MIDI output channel, 1 to 16.
  channel: number;
  // Program Change number (the sound of the Roland).
  program: number;
}

export interface TimedMessage {
  // Song time in ms at the speed, from the start of the lead-in.
  atMs: number;
  data: readonly number[];
}

// The song time starts this many beats before the first note.
export function startBeat(song: Song): number {
  return (song.notes[0]?.start ?? 0) - LEAD_IN_BEATS;
}

// Song position in beats (from the song start) after `songMs` of song time.
export function songBeatAt(
  song: Song,
  speedPercent: number,
  songMs: number,
): number {
  return startBeat(song) + msToBeats(songMs, song.bpm, speedPercent);
}

function statusOf(message: TimedMessage): number {
  return (message.data[0] ?? 0) & STATUS_MASK;
}

export function startsNote(message: TimedMessage): boolean {
  return statusOf(message) === NOTE_ON;
}

// At the same time: Program Change, then Note Off, then Note On. A note that
// ends where the next one starts must not cut the next one.
const ORDER: Readonly<Record<number, number>> = {
  [PROGRAM_CHANGE]: 0,
  [NOTE_OFF]: 1,
  [NOTE_ON]: 2,
};

function compare(a: TimedMessage, b: TimedMessage): number {
  return (
    a.atMs - b.atMs || (ORDER[statusOf(a)] ?? 3) - (ORDER[statusOf(b)] ?? 3)
  );
}

function noteMessages(
  song: Song,
  options: ListenOptions,
  note: SongNote,
): TimedMessage[] {
  const at = (beat: number): number =>
    beatsToMs(beat - startBeat(song), song.bpm, options.speed);
  return [
    {
      atMs: at(note.start),
      data: noteOnBytes(options.channel, note.pitch),
    },
    {
      atMs: at(note.start + note.length),
      data: noteOffBytes(options.channel, note.pitch),
    },
  ];
}

// Every message of the song in time order: Program Change first, then
// Note On at the start of each block at the hit line and Note Off at its end.
export function buildSchedule(
  song: Song,
  options: ListenOptions,
): TimedMessage[] {
  const program: TimedMessage = {
    atMs: 0,
    data: programChangeBytes(options.channel, options.program),
  };
  const notes = song.notes.flatMap((note) => noteMessages(song, options, note));
  return [program, ...notes].sort(compare);
}

export function endMs(schedule: readonly TimedMessage[]): number {
  return schedule.at(-1)?.atMs ?? 0;
}

export interface Due {
  due: TimedMessage[];
  // Index of the first message that is not taken yet.
  cursor: number;
}

// The messages from `cursor` on with a time before `untilMs`.
export function takeDue(
  schedule: readonly TimedMessage[],
  cursor: number,
  untilMs: number,
): Due {
  const rest = schedule.slice(cursor);
  const count = rest.findIndex((message) => message.atMs >= untilMs);
  const taken = count === -1 ? rest.length : count;
  return { due: rest.slice(0, taken), cursor: cursor + taken };
}

// The notes that were started and not ended by the first `cursor` messages.
export function soundingNotes(
  schedule: readonly TimedMessage[],
  cursor: number,
): number[] {
  const sounding = new Set<number>();
  for (const message of schedule.slice(0, cursor)) {
    const note = message.data[1] ?? 0;
    if (statusOf(message) === NOTE_ON) sounding.add(note);
    if (statusOf(message) === NOTE_OFF) sounding.delete(note);
  }
  return [...sounding];
}

// On stop (D18): Note Off for every note that the app started, then CC 123.
export function stopMessages(
  schedule: readonly TimedMessage[],
  cursor: number,
  channel: number,
): number[][] {
  return [
    ...soundingNotes(schedule, cursor).map((note) =>
      noteOffBytes(channel, note),
    ),
    allNotesOffBytes(channel),
  ];
}
