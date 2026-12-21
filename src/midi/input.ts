import type { MidiInputLike } from "./types";

type InputBinder = (input: MidiInputLike | null) => void;

export function createInputBinder(
  onData: (data: Uint8Array, stamp?: number) => void,
): InputBinder {
  let bound: MidiInputLike | null = null;
  return (input) => {
    if (input === bound) return;
    if (bound) bound.onmidimessage = null;
    bound = input;
    if (input === null) return;
    input.onmidimessage = (event) => {
      if (event.data) onData(event.data, event.timeStamp);
    };
  };
}
