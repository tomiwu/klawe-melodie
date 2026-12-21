import { parseMessage } from "../midi/parse";

export interface NoteEvent {
  type: "noteOn" | "noteOff";
  note: number;
  velocity: number;
}

export type NoteListener = (event: NoteEvent) => void;

export interface NoteBus {
  emit: NoteListener;
  subscribe: (listener: NoteListener) => () => void;
}

export function midiToNoteEvent(data: ArrayLike<number>): NoteEvent | null {
  const message = parseMessage(data);
  if (message.kind === "other") return null;
  return {
    type: message.kind,
    note: message.note,
    velocity: message.velocity,
  };
}

export function createBus(): NoteBus {
  const listeners = new Set<NoteListener>();
  return {
    emit: (event) => {
      for (const listener of [...listeners]) listener(event);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
