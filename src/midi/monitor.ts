// MIDI monitor state (ADR 0002 point 8, PRD D21). Pure code: a ring buffer
// of the last messages and a recorder for the input.
import { noteNameOf } from "../notes/colours";
import { parseMessage } from "./parse";
import type { Recording, RecordedEvent } from "./recording";

export const MONITOR_SIZE = 50;

export type Direction = "in" | "out";

export interface MonitorEntry {
  direction: Direction;
  // Milliseconds on the clock of the app.
  t: number;
  text: string;
}

export interface Monitor {
  add: (direction: Direction, t: number, data: ArrayLike<number>) => void;
  entries: () => readonly MonitorEntry[];
  startRecording: (t: number) => void;
  stopRecording: () => void;
  isRecording: () => boolean;
  // Null when no recording was started yet.
  exportRecording: (name: string) => Recording | null;
}

const FIRST_SYSTEM_STATUS = 0xf0;
const OCTAVE_SIZE = 12;
const LOWEST_OCTAVE = -1;
const BEND_SHIFT = 7;
const HEX_BASE = 16;
const HEX_WIDTH = 2;

function hex(data: ArrayLike<number>): string {
  return Array.from(data, (byte) =>
    byte.toString(HEX_BASE).toUpperCase().padStart(HEX_WIDTH, "0"),
  ).join(" ");
}

function pitchName(midi: number): string {
  const octave = Math.floor(midi / OCTAVE_SIZE) + LOWEST_OCTAVE;
  return `${noteNameOf(midi)}${String(octave)}`;
}

function noteText(data: ArrayLike<number>): string {
  const message = parseMessage(data);
  const name = message.kind === "noteOn" ? "Note On" : "Note Off";
  const pitch = pitchName(message.note);
  return `${name} ch${String(message.channel)} ${pitch} v${String(message.velocity)}`;
}

// The text after the channel, for each message type: [length, text].
type Format = readonly [number, (data: ArrayLike<number>) => string];

const FORMATS: Record<number, Format> = {
  0x80: [3, noteText],
  0x90: [3, noteText],
  0xb0: [
    3,
    (d) =>
      `Control Change ch${String(channelOf(d))} cc${String(d[1])} v${String(d[2])}`,
  ],
  0xc0: [2, (d) => `Program Change ch${String(channelOf(d))} p${String(d[1])}`],
  0xe0: [3, (d) => `Pitch Bend ch${String(channelOf(d))} ${String(bendOf(d))}`],
};

function channelOf(data: ArrayLike<number>): number {
  return parseMessage(data).channel;
}

function bendOf(data: ArrayLike<number>): number {
  return ((data[2] ?? 0) << BEND_SHIFT) | (data[1] ?? 0);
}

// A short English text for one raw message, for example "Note On ch1 C4 v90".
export function describeMessage(data: ArrayLike<number>): string {
  const status = data[0];
  if (status === undefined) return "Empty message";
  if (status >= FIRST_SYSTEM_STATUS) return `System ${hex(data)}`;
  const format = FORMATS[status & FIRST_SYSTEM_STATUS];
  if (format?.[0] !== data.length) return `Other ${hex(data)}`;
  return format[1](data);
}

export function createMonitor(): Monitor {
  let entries: MonitorEntry[] = [];
  let events: RecordedEvent[] | null = null;
  let startedAt = 0;
  let recording = false;

  const record = (t: number, data: ArrayLike<number>): void => {
    if (recording) events?.push({ t: t - startedAt, data: Array.from(data) });
  };

  return {
    add: (direction, t, data) => {
      const text = describeMessage(data);
      entries = [...entries, { direction, t, text }].slice(-MONITOR_SIZE);
      if (direction === "in") record(t, data);
    },
    entries: () => entries,
    startRecording: (t) => {
      startedAt = t;
      events = [];
      recording = true;
    },
    stopRecording: () => {
      recording = false;
    },
    isRecording: () => recording,
    exportRecording: (name) => (events ? { name, events: [...events] } : null),
  };
}
