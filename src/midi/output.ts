// Encode MIDI messages for the output channel (ADR 0002 point 4).
import type { MidiSink } from "./types";

export const DEFAULT_VELOCITY = 90;

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const PROGRAM_CHANGE = 0xc0;
const ALL_NOTES_OFF_CC = 123;
const DATA_MASK = 0x7f;

// `channel` is 1 to 16. The status byte holds channel - 1.
function status(base: number, channel: number): number {
  if (!Number.isInteger(channel) || channel < 1 || channel > 16) {
    throw new RangeError(
      `MIDI channel must be 1 to 16, got ${String(channel)}`,
    );
  }
  return base + channel - 1;
}

export function noteOnBytes(
  channel: number,
  note: number,
  velocity: number = DEFAULT_VELOCITY,
): number[] {
  return [status(NOTE_ON, channel), note & DATA_MASK, velocity & DATA_MASK];
}

export function noteOffBytes(channel: number, note: number): number[] {
  return [status(NOTE_OFF, channel), note & DATA_MASK, 0];
}

export function programChangeBytes(channel: number, program: number): number[] {
  return [status(PROGRAM_CHANGE, channel), program & DATA_MASK];
}

export function allNotesOffBytes(channel: number): number[] {
  return [status(CONTROL_CHANGE, channel), ALL_NOTES_OFF_CC, 0];
}

export function noteOn(
  out: MidiSink,
  channel: number,
  note: number,
  velocity: number = DEFAULT_VELOCITY,
): void {
  out.send(noteOnBytes(channel, note, velocity));
}

export function noteOff(out: MidiSink, channel: number, note: number): void {
  out.send(noteOffBytes(channel, note));
}

export function programChange(
  out: MidiSink,
  channel: number,
  program: number,
): void {
  out.send(programChangeBytes(channel, program));
}

export function allNotesOff(out: MidiSink, channel: number): void {
  out.send(allNotesOffBytes(channel));
}
