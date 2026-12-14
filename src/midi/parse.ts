// Parse one raw MIDI message (ADR 0002 point 2). Pure code.

export type MidiKind = "noteOn" | "noteOff" | "other";

export interface ParsedMidi {
  kind: MidiKind;
  // 1 to 16. 0 for system messages and empty messages.
  channel: number;
  note: number;
  velocity: number;
}

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const FIRST_CHANNEL_STATUS = 0x80;
const FIRST_SYSTEM_STATUS = 0xf0;
const NOTE_MESSAGE_LENGTH = 3;

function byteAt(data: ArrayLike<number>, index: number): number {
  return data[index] ?? 0;
}

function channelOf(status: number): number {
  const isChannelMessage =
    status >= FIRST_CHANNEL_STATUS && status < FIRST_SYSTEM_STATUS;
  return isChannelMessage ? (status & 0x0f) + 1 : 0;
}

function kindOf(status: number, velocity: number): MidiKind {
  const type = status & 0xf0;
  if (type === NOTE_OFF) return "noteOff";
  if (type !== NOTE_ON) return "other";
  return velocity > 0 ? "noteOn" : "noteOff";
}

export function parseMessage(data: ArrayLike<number>): ParsedMidi {
  const status = byteAt(data, 0);
  const velocity = byteAt(data, 2);
  const complete = data.length >= NOTE_MESSAGE_LENGTH;
  return {
    kind: complete ? kindOf(status, velocity) : "other",
    channel: channelOf(status),
    note: byteAt(data, 1),
    velocity,
  };
}
