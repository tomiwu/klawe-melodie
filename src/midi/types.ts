// The subset of Web MIDI that the app uses (ADR 0002 point 1).
// Real `MIDIAccess` objects and the test fakes both fit these interfaces.

export interface MidiPortLike {
  readonly id: string;
  readonly name: string | null;
  readonly state: "connected" | "disconnected";
}

export interface MidiMessageEventLike {
  readonly data: Uint8Array | null;
}

export interface MidiInputLike extends MidiPortLike {
  onmidimessage: ((event: MidiMessageEventLike) => void) | null;
}

export interface MidiOutputLike extends MidiPortLike {
  // `timestamp` is in the `performance.now()` time base. A time in the past
  // (or none) means: send now.
  send: (data: readonly number[], timestamp?: number) => void;
}

export interface MidiPortMapLike<T> {
  values: () => Iterable<T>;
}

export interface MidiAccessLike {
  readonly inputs: MidiPortMapLike<MidiInputLike>;
  readonly outputs: MidiPortMapLike<MidiOutputLike>;
  onstatechange: (() => void) | null;
}

// Only the part of an output that the encoders need.
export type MidiSink = Pick<MidiOutputLike, "send">;
