// Recording format (PRD section 8): timed MIDI input messages.
// The test fixtures in `test/fixtures/midi/` use the same format.
import { noteOff, noteOn, DEFAULT_VELOCITY } from "./output";

export interface RecordedEvent {
  // Milliseconds from the start of the recording.
  t: number;
  data: number[];
}

export interface Recording {
  name: string;
  events: RecordedEvent[];
}

export type RecordingResult =
  { ok: true; recording: Recording } | { ok: false; error: string };

const FIRST_STATUS = 0x80;
const MAX_STATUS = 0xff;
const MAX_DATA_BYTE = 0x7f;
const MAX_MESSAGE_LENGTH = 3;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isByteList(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MAX_MESSAGE_LENGTH &&
    value.every((byte) => Number.isInteger(byte))
  );
}

// The error text for one message, or null when the message is good.
function dataError(data: unknown): string | null {
  if (!isByteList(data)) return "data must be 1 to 3 integers";
  const [status = 0, ...rest] = data;
  if (status < FIRST_STATUS || status > MAX_STATUS) {
    return "first byte must be a status byte (128 to 255)";
  }
  if (rest.some((byte) => byte < 0 || byte > MAX_DATA_BYTE)) {
    return "data bytes must be 0 to 127";
  }
  return null;
}

function timeError(t: unknown, previous: number): string | null {
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0) {
    return "t must be a number of milliseconds, 0 or more";
  }
  if (t < previous) return "t must not be smaller than the time before it";
  return null;
}

function eventError(event: unknown, previous: number): string | null {
  if (!isObject(event)) return "must be an object";
  return timeError(event["t"], previous) ?? dataError(event["data"]);
}

function eventsError(events: unknown[]): string | null {
  let previous = 0;
  for (const [index, event] of events.entries()) {
    const error = eventError(event, previous);
    if (error !== null) return `event ${String(index)}: ${error}`;
    previous = (event as RecordedEvent).t;
  }
  return null;
}

function headerError(value: unknown): string | null {
  if (!isObject(value)) return "recording must be an object";
  const name = value["name"];
  if (typeof name !== "string" || name === "") {
    return "name must be a non-empty string";
  }
  if (!Array.isArray(value["events"])) return "events must be an array";
  return null;
}

export function validateRecording(value: unknown): RecordingResult {
  const error = headerError(value) ?? eventsError((value as Recording).events);
  if (error !== null) return { ok: false, error };
  return { ok: true, recording: value as Recording };
}

export interface RecordedNote {
  note: number;
  // Milliseconds from the start.
  start: number;
  duration: number;
  velocity?: number;
}

// Collects the bytes that the output encoders send.
function collect(into: number[][]): {
  send: (data: readonly number[]) => void;
} {
  return {
    send: (data) => {
      into.push([...data]);
    },
  };
}

function eventsOf(note: RecordedNote, channel: number): RecordedEvent[] {
  const messages: number[][] = [];
  const sink = collect(messages);
  noteOn(sink, channel, note.note, note.velocity ?? DEFAULT_VELOCITY);
  noteOff(sink, channel, note.note);
  const [on = [], off = []] = messages;
  return [
    { t: note.start, data: on },
    { t: note.start + note.duration, data: off },
  ];
}

// A note off sorts before a note on at the same time.
function byTime(a: RecordedEvent, b: RecordedEvent): number {
  return a.t - b.t || (a.data[0] ?? 0) - (b.data[0] ?? 0);
}

// Build a recording from notes, for tests. `channel` is 1 to 16.
export function recordingFromNotes(
  name: string,
  notes: readonly RecordedNote[],
  channel = 1,
): Recording {
  const events = notes.flatMap((note) => eventsOf(note, channel));
  return { name, events: events.sort(byTime) };
}
