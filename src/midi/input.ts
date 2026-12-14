// Listen to the MIDI input that the port choice picked. Thin glue.
import type { MidiInputLike } from "./types";

export type InputBinder = (input: MidiInputLike | null) => void;

// Returns a function that moves the listener to a new input (or to none).
// Only one input has the listener at a time.
export function createInputBinder(
  onData: (data: Uint8Array) => void,
): InputBinder {
  let bound: MidiInputLike | null = null;
  return (input) => {
    if (input === bound) return;
    if (bound) bound.onmidimessage = null;
    bound = input;
    if (input === null) return;
    input.onmidimessage = (event) => {
      if (event.data) onData(event.data);
    };
  };
}
