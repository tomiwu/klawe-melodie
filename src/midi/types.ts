export interface MidiPortLike {
  readonly id: string;
  readonly name: string | null;
  readonly state: "connected" | "disconnected";
}

export interface MidiMessageEventLike {
  readonly timeStamp?: number;
  readonly data: Uint8Array | null;
}

type MidiStateHandler = { handle(event?: unknown): void }["handle"];

type MidiHandler = {
  handle(event: MidiMessageEventLike): void;
}["handle"];

export interface MidiInputLike extends MidiPortLike {
  onmidimessage: MidiHandler | null;
}

export interface MidiOutputLike extends MidiPortLike {
  send: (data: readonly number[], timestamp?: number) => void;
}

interface MidiPortMapLike<T> {
  values: () => Iterable<T>;
}

export interface MidiAccessLike {
  readonly inputs: MidiPortMapLike<MidiInputLike>;
  readonly outputs: MidiPortMapLike<MidiOutputLike>;
  onstatechange: MidiStateHandler | null;
}

export type MidiSink = Pick<MidiOutputLike, "send">;
