import type {
  MidiAccessLike,
  MidiInputLike,
  MidiMessageEventLike,
  MidiOutputLike,
} from "../../src/midi/types";

// Fake Web MIDI objects for unit tests. No real device, no network.

export interface FakeInput extends MidiInputLike {
  state: "connected" | "disconnected";
  emit: (data: readonly number[]) => void;
}

export interface FakeOutput extends MidiOutputLike {
  state: "connected" | "disconnected";
  readonly sent: number[][];
}

export interface FakeAccess extends MidiAccessLike {
  inputs: { values: () => FakeInput[] };
  outputs: { values: () => FakeOutput[] };
  fireStateChange: () => void;
}

let nextId = 0;

function makeId(): string {
  nextId += 1;
  return `fake-${String(nextId)}`;
}

export function fakeInput(name: string | null = "GO:KEYS"): FakeInput {
  const input: FakeInput = {
    id: makeId(),
    name,
    state: "connected",
    onmidimessage: null,
    emit(data) {
      const event: MidiMessageEventLike = { data: Uint8Array.from(data) };
      input.onmidimessage?.(event);
    },
  };
  return input;
}

export function fakeOutput(name: string | null = "GO:KEYS"): FakeOutput {
  const sent: number[][] = [];
  return {
    id: makeId(),
    name,
    state: "connected",
    sent,
    send(data) {
      sent.push([...data]);
    },
  };
}

export function fakeAccess(
  inputs: FakeInput[],
  outputs: FakeOutput[],
): FakeAccess {
  const access: FakeAccess = {
    inputs: { values: () => inputs },
    outputs: { values: () => outputs },
    onstatechange: null,
    fireStateChange() {
      access.onstatechange?.();
    },
  };
  return access;
}
