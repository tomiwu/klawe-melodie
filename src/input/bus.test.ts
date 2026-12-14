import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateRecording } from "../midi/recording";
import { createBus, midiToNoteEvent, type NoteEvent } from "./bus";

function collect() {
  const bus = createBus();
  const events: NoteEvent[] = [];
  bus.subscribe((event) => events.push(event));
  return { bus, events };
}

describe("midiToNoteEvent", () => {
  it("converts Note On", () => {
    expect(midiToNoteEvent([0x90, 60, 90])).toEqual({
      type: "noteOn",
      note: 60,
      velocity: 90,
    });
  });

  it("converts Note Off", () => {
    expect(midiToNoteEvent([0x80, 60, 0])).toEqual({
      type: "noteOff",
      note: 60,
      velocity: 0,
    });
  });

  it("reads Note On with velocity 0 as Note Off (PRD D14)", () => {
    expect(midiToNoteEvent([0x90, 62, 0])?.type).toBe("noteOff");
  });

  it("accepts any channel (PRD D14)", () => {
    expect(midiToNoteEvent([0x9f, 64, 70])?.note).toBe(64);
  });

  it.each([[[0xb0, 123, 0]], [[0xc0, 5]], [[0xf8]], [[]]])(
    "gives null for %j",
    (data) => {
      expect(midiToNoteEvent(data)).toBeNull();
    },
  );
});

describe("note bus", () => {
  it("gives an event to every listener in order", () => {
    const bus = createBus();
    const log: string[] = [];
    bus.subscribe(() => log.push("first"));
    bus.subscribe(() => log.push("second"));
    bus.emit({ type: "noteOn", note: 60, velocity: 90 });
    expect(log).toEqual(["first", "second"]);
  });

  it("stops after unsubscribe", () => {
    const bus = createBus();
    const events: NoteEvent[] = [];
    const stop = bus.subscribe((event) => events.push(event));
    bus.emit({ type: "noteOn", note: 60, velocity: 90 });
    stop();
    bus.emit({ type: "noteOff", note: 60, velocity: 0 });
    expect(events).toHaveLength(1);
  });

  it("allows an unsubscribe during an emit", () => {
    const bus = createBus();
    const log: string[] = [];
    const stop = bus.subscribe(() => {
      log.push("once");
      stop();
    });
    bus.subscribe(() => log.push("other"));
    bus.emit({ type: "noteOn", note: 60, velocity: 90 });
    bus.emit({ type: "noteOn", note: 60, velocity: 90 });
    expect(log).toEqual(["once", "other", "other"]);
  });

  it("carries a recorded MIDI sequence as note events", () => {
    const result = validateRecording(
      JSON.parse(readFileSync("test/fixtures/midi/scale-c-major.json", "utf8")),
    );
    if (!result.ok) throw new Error(result.error);
    const { bus, events } = collect();
    for (const { data } of result.recording.events) {
      const event = midiToNoteEvent(data);
      if (event) bus.emit(event);
    }
    expect(events).toHaveLength(16);
    expect(
      events.filter((e) => e.type === "noteOn").map((e) => e.note),
    ).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
  });
});
