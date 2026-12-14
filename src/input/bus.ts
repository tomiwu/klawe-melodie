// One input bus. MIDI input, the on-screen keyboard and the computer keys
// all produce the same `NoteEvent` (PRD 4.5, D14, D20, D22). Pure code.
import { parseMessage } from "../midi/parse";

export interface NoteEvent {
  type: "noteOn" | "noteOff";
  note: number;
  velocity: number;
}

export type NoteListener = (event: NoteEvent) => void;

export interface NoteBus {
  emit: NoteListener;
  // Returns the function that removes the listener.
  subscribe: (listener: NoteListener) => () => void;
}

// A raw MIDI message as a note event. Null for every other message.
// Any channel is accepted. Note On with velocity 0 is Note Off (PRD D14).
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
      // Copy first: a listener may unsubscribe during the emit.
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
