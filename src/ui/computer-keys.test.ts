import { describe, expect, it } from "vitest";
import type { NoteEvent } from "../input/bus";
import { createComputerKeys, type KeyInput } from "./computer-keys";

function setup() {
  const events: NoteEvent[] = [];
  const keys = createComputerKeys((event) => events.push(event));
  return { keys, events };
}

const press = (code: string, extra: Partial<KeyInput> = {}): KeyInput => ({
  code,
  repeat: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
});

describe("computer keys", () => {
  it("sends Note On on key down and Note Off on key up", () => {
    const { keys, events } = setup();
    keys.down(press("KeyA"));
    keys.up(press("KeyA"));
    expect(events).toEqual([
      { type: "noteOn", note: 60, velocity: 90 },
      { type: "noteOff", note: 60, velocity: 0 },
    ]);
  });

  it("ignores key repeat", () => {
    const { keys, events } = setup();
    keys.down(press("KeyA"));
    keys.down(press("KeyA", { repeat: true }));
    keys.down(press("KeyA"));
    expect(events).toHaveLength(1);
  });

  it("ignores keys that are not in the map", () => {
    const { keys, events } = setup();
    keys.down(press("KeyQ"));
    keys.up(press("KeyQ"));
    expect(events).toEqual([]);
  });

  it("ignores a key up without a key down", () => {
    const { keys, events } = setup();
    keys.up(press("KeyA"));
    expect(events).toEqual([]);
  });

  it.each(["ctrlKey", "metaKey", "altKey"] as const)(
    "ignores a key down with %s",
    (modifier) => {
      const { keys, events } = setup();
      keys.down(press("KeyA", { [modifier]: true }));
      expect(events).toEqual([]);
    },
  );

  it("still releases a key when a modifier is held at key up", () => {
    const { keys, events } = setup();
    keys.down(press("KeyA"));
    keys.up(press("KeyA", { ctrlKey: true }));
    expect(events.map((event) => event.type)).toEqual(["noteOn", "noteOff"]);
  });

  it("plays a chord of several keys", () => {
    const { keys, events } = setup();
    keys.down(press("KeyA"));
    keys.down(press("KeyD"));
    keys.up(press("KeyA"));
    keys.up(press("KeyD"));
    expect(
      events.map((event) => `${event.type}:${String(event.note)}`),
    ).toEqual(["noteOn:60", "noteOn:64", "noteOff:60", "noteOff:64"]);
  });

  it("releases all held keys", () => {
    const { keys, events } = setup();
    keys.down(press("KeyA"));
    keys.down(press("KeyW"));
    keys.releaseAll();
    keys.releaseAll();
    expect(events.filter((event) => event.type === "noteOff")).toHaveLength(2);
  });
});
