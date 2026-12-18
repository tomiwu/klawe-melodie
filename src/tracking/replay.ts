import { midiToNoteEvent } from "../input/bus";
import type { Entry, Input, Session } from "./session";

export type Arrival = Entry & Input;

export function isInput(entry: Entry): entry is Arrival {
  return (
    entry.kind === "reset" ||
    entry.kind === "resetOffset" ||
    entry.kind === "camera" ||
    entry.kind === "keyboard" ||
    entry.kind === "midi"
  );
}

export function noteRow(entry: Entry) {
  if (entry.kind !== "midi") return null;
  const note = midiToNoteEvent(entry.event.data);
  return note && { seq: entry.seq, t: entry.event.t, ...note };
}

export function replay(
  session: Session,
  receive: (input: Arrival) => void,
  observe: (entry: Entry) => void,
) {
  let index = 0;
  const peek = () => session.entries[index];
  function advance(until: number) {
    while ((peek()?.receivedMs ?? Infinity) <= until && peek()) step();
  }
  function step() {
    const entry = peek();
    if (!entry) return;
    index++;
    if (isInput(entry)) receive(entry);
    observe(entry);
  }
  const renders = session.entries.some((e) => e.kind === "render");
  function frame() {
    while (peek()) {
      const entry = peek();
      step();
      if (!renders || entry?.kind === "render") return;
    }
  }
  const time = () => session.entries[index - 1]?.receivedMs ?? 0;
  return { advance, step, frame, peek, time };
}
