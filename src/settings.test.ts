import { describe, expect, it } from "vitest";
import {
  DEFAULT_OUT_CHANNEL,
  OUT_CHANNEL_KEY,
  SHOW_KEYBOARD_KEY,
  isKeyboardVisible,
  loadOutChannel,
  loadShowKeyboard,
  saveOutChannel,
  saveShowKeyboard,
  type StorageLike,
} from "./settings";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("settings", () => {
  it("uses the documented key", () => {
    expect(OUT_CHANNEL_KEY).toBe("klawe-melodie.midi.outChannel");
  });

  it("defaults to channel 1", () => {
    expect(DEFAULT_OUT_CHANNEL).toBe(1);
    expect(loadOutChannel(fakeStorage())).toBe(1);
  });

  it("round-trips every channel", () => {
    for (let channel = 1; channel <= 16; channel += 1) {
      const storage = fakeStorage();
      saveOutChannel(storage, channel);
      expect(storage.data[OUT_CHANNEL_KEY]).toBe(String(channel));
      expect(loadOutChannel(storage)).toBe(channel);
    }
  });

  it.each(["0", "17", "abc", "", "2.5", "-1", "3x"])(
    "falls back to 1 for the stored value %j",
    (value) => {
      expect(loadOutChannel(fakeStorage({ [OUT_CHANNEL_KEY]: value }))).toBe(1);
    },
  );

  it("does not save an invalid channel", () => {
    const storage = fakeStorage();
    saveOutChannel(storage, 17);
    expect(storage.data).toEqual({});
  });
});

describe("on-screen keyboard setting (PRD D22)", () => {
  it("uses its own key", () => {
    expect(SHOW_KEYBOARD_KEY).toBe("klawe-melodie.ui.showKeyboard");
  });

  it("has no choice at first", () => {
    expect(loadShowKeyboard(fakeStorage())).toBeNull();
  });

  it("round-trips both choices", () => {
    const storage = fakeStorage();
    saveShowKeyboard(storage, true);
    expect(loadShowKeyboard(storage)).toBe(true);
    saveShowKeyboard(storage, false);
    expect(storage.data[SHOW_KEYBOARD_KEY]).toBe("false");
    expect(loadShowKeyboard(storage)).toBe(false);
  });

  it.each(["yes", "1", "", "TRUE"])(
    "has no choice for the stored value %j",
    (value) => {
      expect(
        loadShowKeyboard(fakeStorage({ [SHOW_KEYBOARD_KEY]: value })),
      ).toBeNull();
    },
  );

  it("is shown with no MIDI input and hidden with one", () => {
    expect(isKeyboardVisible(null, false)).toBe(true);
    expect(isKeyboardVisible(null, true)).toBe(false);
  });

  it("follows the choice of the user over the default", () => {
    expect(isKeyboardVisible(true, true)).toBe(true);
    expect(isKeyboardVisible(false, false)).toBe(false);
  });
});
