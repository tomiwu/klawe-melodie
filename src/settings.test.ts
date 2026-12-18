import { describe, expect, it } from "vitest";
import {
  DEFAULT_OPTIONS,
  DEFAULT_OUT_CHANNEL,
  OPTIONS_KEY,
  PROGRAMS,
  OUT_CHANNEL_KEY,
  SHOW_KEYBOARD_KEY,
  isKeyboardVisible,
  loadOptions,
  loadOutChannel,
  normaliseSpeed,
  loadShowKeyboard,
  saveOptions,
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

describe("game options (PRD D6, D11, D12)", () => {
  it("uses the documented key", () => {
    expect(OPTIONS_KEY).toBe("klawe-melodie.options");
  });

  it("defaults to Poczekaj na mnie, 60 % and hints on", () => {
    expect(DEFAULT_OPTIONS).toEqual({
      mode: "waitForMe",
      speed: 60,
      hints: true,
      program: 0,
      handView: true,
      fingering: "oneHand",
      cameraCheck: false,
      tree: false,
      treeAddress: "192.168.20.12",
      midiControls: true,
    });
    expect(loadOptions(fakeStorage())).toEqual(DEFAULT_OPTIONS);
  });

  it("round-trips the options", () => {
    const storage = fakeStorage();
    const options = {
      mode: "findColour",
      speed: 50,
      hints: false,
      program: 73,
      handView: true,
      fingering: "twoHands",
      cameraCheck: true,
      tree: true,
      treeAddress: "choinka.local:8080",
      midiControls: false,
    } as const;
    saveOptions(storage, options);
    expect(JSON.parse(storage.data[OPTIONS_KEY] ?? "")).toEqual(options);
    expect(loadOptions(storage)).toEqual(options);
  });

  it.each(["", "not json", "null", "42", '"text"', "[]"])(
    "uses the defaults for the stored text %j",
    (text) => {
      expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: text }))).toEqual(
        DEFAULT_OPTIONS,
      );
    },
  );

  it("replaces each bad field with its default", () => {
    const text = JSON.stringify({ mode: "other", speed: "fast", hints: 1 });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: text }))).toEqual(
      DEFAULT_OPTIONS,
    );
  });

  it("keeps the good fields next to a bad one", () => {
    const text = JSON.stringify({ mode: "listen", speed: "x", hints: false });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: text }))).toEqual({
      mode: "listen",
      speed: 60,
      hints: false,
      program: 0,
      handView: true,
      fingering: "oneHand",
      cameraCheck: false,
      tree: false,
      treeAddress: "192.168.20.12",
      midiControls: true,
    });
  });

  it("keeps a stored hand view choice and replaces a bad one", () => {
    const on = JSON.stringify({ handView: true });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: on })).handView).toBe(true);
    const bad = JSON.stringify({ handView: "yes" });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: bad })).handView).toBe(
      true,
    );
  });

  it("keeps a stored camera check choice and replaces a bad one", () => {
    const on = JSON.stringify({ cameraCheck: true });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: on })).cameraCheck).toBe(
      true,
    );
    const bad = JSON.stringify({ cameraCheck: "yes" });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: bad })).cameraCheck).toBe(
      false,
    );
  });

  it("lists the four sounds of the setting Brzmienie (PRD D17)", () => {
    expect(PROGRAMS).toEqual([0, 8, 10, 73]);
  });

  it.each([8, 10, 73])("keeps the stored program %i", (program) => {
    const text = JSON.stringify({ program });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: text })).program).toBe(
      program,
    );
  });

  it.each([1, -1, 128, "8", null, 8.5])(
    "replaces the stored program %j with 0",
    (program) => {
      const text = JSON.stringify({ program });
      expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: text })).program).toBe(0);
    },
  );

  it("rounds the speed to the step and keeps it in range", () => {
    expect(normaliseSpeed(25)).toBe(25);
    expect(normaliseSpeed(100)).toBe(100);
    expect(normaliseSpeed(52)).toBe(50);
    expect(normaliseSpeed(53)).toBe(55);
    expect(normaliseSpeed(5)).toBe(25);
    expect(normaliseSpeed(400)).toBe(100);
    expect(normaliseSpeed(Number.NaN)).toBe(60);
    expect(normaliseSpeed("70")).toBe(60);
  });

  it("fixes a stored speed that is out of range", () => {
    const text = JSON.stringify({ speed: 7 });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: text })).speed).toBe(25);
  });

  it("saves a speed that is out of range as a valid speed", () => {
    const storage = fakeStorage();
    saveOptions(storage, { ...DEFAULT_OPTIONS, speed: 1000 });
    expect(loadOptions(storage).speed).toBe(100);
  });
});

describe("fingering option", () => {
  it("loads a stored method and falls back to one hand for a bad value", () => {
    const good = JSON.stringify({ fingering: "twoHands" });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: good })).fingering).toBe(
      "twoHands",
    );
    const bad = JSON.stringify({ fingering: "threeHands" });
    expect(loadOptions(fakeStorage({ [OPTIONS_KEY]: bad })).fingering).toBe(
      "oneHand",
    );
  });
});

describe("tree options (issue 59)", () => {
  const load = (stored: object) =>
    loadOptions(fakeStorage({ [OPTIONS_KEY]: JSON.stringify(stored) }));

  it("is off by default with the address of the living room tree", () => {
    expect(DEFAULT_OPTIONS.tree).toBe(false);
    expect(DEFAULT_OPTIONS.treeAddress).toBe("192.168.20.12");
  });

  it("loads options saved before the tree existed", () => {
    const old = {
      mode: "listen",
      speed: 80,
      hints: false,
      program: 8,
      handView: true,
      fingering: "none",
      cameraCheck: true,
    };
    expect(load(old)).toEqual({
      ...old,
      tree: false,
      treeAddress: "192.168.20.12",
      midiControls: true,
    });
  });

  it("keeps a stored MIDI controls switch and replaces a bad one", () => {
    expect(load({ midiControls: false }).midiControls).toBe(false);
    expect(load({ midiControls: "no" }).midiControls).toBe(true);
    expect(load({}).midiControls).toBe(true);
  });

  it("keeps a stored switch and replaces a bad one", () => {
    expect(load({ tree: true }).tree).toBe(true);
    expect(load({ tree: "yes" }).tree).toBe(false);
  });

  it("keeps a good address in its short form", () => {
    expect(load({ treeAddress: "10.0.0.5:81" }).treeAddress).toBe(
      "10.0.0.5:81",
    );
    expect(load({ treeAddress: " http://tree.lan/ " }).treeAddress).toBe(
      "tree.lan",
    );
  });

  it.each(["", "https://tree", "a b", 5, null, "tree/api"])(
    "replaces the bad address %j",
    (treeAddress) => {
      expect(load({ treeAddress }).treeAddress).toBe("192.168.20.12");
    },
  );

  it("does not save a bad address", () => {
    const storage = fakeStorage();
    saveOptions(storage, { ...DEFAULT_OPTIONS, treeAddress: "https://x" });
    const stored = JSON.parse(storage.data[OPTIONS_KEY] ?? "") as {
      treeAddress: string;
    };
    expect(stored.treeAddress).toBe("192.168.20.12");
  });
});
