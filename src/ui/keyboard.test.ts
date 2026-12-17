import { describe, expect, it } from "vitest";
import { createBus, type NoteEvent } from "../input/bus";
import { colourOf } from "../notes/colours";
import {
  connectKeyboard,
  createKeyboardInput,
  keyModels,
  keyboardShown,
  pitchLabel,
  type KeyboardView,
} from "./keyboard";

function fakeView() {
  const calls: string[] = [];
  const view: KeyboardView = {
    mark: (pitch, mark, on) =>
      calls.push(`${mark}:${String(pitch)}:${on ? "on" : "off"}`),
  };
  return { view, calls };
}

describe("keyModels", () => {
  const keys = keyModels();

  it("has one key for each pitch from 60 to 84", () => {
    expect(keys.map((key) => key.pitch)).toEqual(
      Array.from({ length: 25 }, (_, index) => 60 + index),
    );
  });

  it("puts a sticker strip on white keys only", () => {
    const c4 = keys.find((key) => key.pitch === 60);
    expect(c4).toMatchObject({ black: false, strip: colourOf(60) });
    const sharp = keys.find((key) => key.pitch === 61);
    expect(sharp).toMatchObject({ black: true, strip: null });
  });

  it("uses percent of the width, as the renderer lanes do", () => {
    const first = keys[0];
    expect(first?.left).toBe(0);
    expect(first?.width).toBeCloseTo(100 / 15);
    const last = keys.at(-1);
    expect((last?.left ?? 0) + (last?.width ?? 0)).toBeCloseTo(100);
  });

  it("gives every key the label of its computer key", () => {
    expect(keys.map((key) => key.shortcut)).toEqual([
      ..."ZSXDCVGBHNJMQ".split(""),
      "2",
      "W",
      "3",
      "E",
      "R",
      "5",
      "T",
      "6",
      "Y",
      "7",
      "U",
      "I",
    ]);
  });

  it("makes black keys narrower than white keys", () => {
    const white = keys.find((key) => key.pitch === 62);
    const black = keys.find((key) => key.pitch === 61);
    expect(black?.width).toBeCloseTo((white?.width ?? 0) * 0.6);
  });
});

describe("pitchLabel", () => {
  it.each([
    [60, "C4"],
    [64, "E4"],
    [71, "H4"],
    [61, "C#4"],
    [84, "C6"],
  ])("names %i as %s", (pitch, label) => {
    expect(pitchLabel(pitch)).toBe(label);
  });
});

describe("keyboard pointer input", () => {
  function setup() {
    const events: NoteEvent[] = [];
    const input = createKeyboardInput((event) => events.push(event));
    return { input, events };
  }

  it("sends Note On on pointer down and Note Off on pointer up", () => {
    const { input, events } = setup();
    input.down(64);
    input.up(64);
    expect(events).toEqual([
      { type: "noteOn", note: 64, velocity: 90 },
      { type: "noteOff", note: 64, velocity: 0 },
    ]);
  });

  it("sends Note On once for a key that is held", () => {
    const { input, events } = setup();
    input.down(64);
    input.down(64);
    expect(events).toHaveLength(1);
  });

  it("ignores a pointer up for a key that is not held", () => {
    const { input, events } = setup();
    input.up(64);
    expect(events).toEqual([]);
  });

  it("releases every held key", () => {
    const { input, events } = setup();
    input.down(60);
    input.down(64);
    input.releaseAll();
    input.releaseAll();
    expect(events.filter((event) => event.type === "noteOff")).toHaveLength(2);
  });
});

describe("connectKeyboard", () => {
  it("flashes the key while a note is pressed", () => {
    const bus = createBus();
    const { view, calls } = fakeView();
    connectKeyboard(bus, view);
    bus.emit({ type: "noteOn", note: 64, velocity: 90 });
    bus.emit({ type: "noteOff", note: 64, velocity: 0 });
    expect(calls).toEqual(["pressed:64:on", "pressed:64:off"]);
  });

  it("flashes keys for notes from any source on the bus", () => {
    const bus = createBus();
    const { view, calls } = fakeView();
    connectKeyboard(bus, view);
    bus.emit({ type: "noteOn", note: 72, velocity: 40 });
    expect(calls).toEqual(["pressed:72:on"]);
  });

  it("highlights one target key and clears the old one", () => {
    const { view, calls } = fakeView();
    const keyboard = connectKeyboard(createBus(), view);
    keyboard.setTargets([64]);
    keyboard.setTargets([64]);
    keyboard.setTargets([65]);
    keyboard.setTargets([]);
    expect(calls).toEqual([
      "target:64:on",
      "target:64:off",
      "target:65:on",
      "target:65:off",
    ]);
  });

  it("highlights several target keys and changes only the difference", () => {
    const { view, calls } = fakeView();
    const keyboard = connectKeyboard(createBus(), view);
    keyboard.setTargets([60, 72]);
    keyboard.setTargets([62, 72]);
    expect(calls).toEqual([
      "target:60:on",
      "target:72:on",
      "target:60:off",
      "target:62:on",
    ]);
  });

  it("stops listening after disconnect", () => {
    const bus = createBus();
    const { view, calls } = fakeView();
    const keyboard = connectKeyboard(bus, view);
    keyboard.disconnect();
    bus.emit({ type: "noteOn", note: 60, velocity: 90 });
    expect(calls).toEqual([]);
  });
});

describe("keyboardShown", () => {
  it("follows the saved choice while the hand view is hidden", () => {
    expect(keyboardShown(true, false)).toBe(true);
    expect(keyboardShown(false, false)).toBe(false);
  });

  it("hides the keyboard while the hand view is visible", () => {
    expect(keyboardShown(true, true)).toBe(false);
    expect(keyboardShown(false, true)).toBe(false);
  });
});
