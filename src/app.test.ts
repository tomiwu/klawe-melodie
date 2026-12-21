import { describe, expect, it } from "vitest";
import {
  fakeAccess,
  fakeInput,
  fakeOutput,
  type FakeAccess,
} from "../test/support/fake-midi";
import { readFileSync } from "node:fs";
import { createApp } from "./app";
import type { Synth } from "./audio/synth";
import type { HandCue } from "./hand/guide";
import type { FingerCheck } from "./camera/finger-check";
import { createBus, type NoteEvent } from "./input/bus";
import { createComputerKeys } from "./ui/computer-keys";
import { createKeyboardInput } from "./ui/keyboard";
import { validateRecording } from "./midi/recording";
import {
  DEFAULT_OPTIONS,
  OPTIONS_KEY,
  OUT_CHANNEL_KEY,
  SHOW_KEYBOARD_KEY,
  type FingeringMethod,
  type Mode,
  type StorageLike,
} from "./settings";
import { SONGS, songById } from "../test/support/songs";
import { fakeTime } from "../test/support/fake-time";
import type { FetchLike, RequestInit } from "./tree/client";
import type { MonitorView } from "./ui/monitor-panel";
import type { View } from "./ui/views";

const noCheck: FingerCheck = {
  start: () => undefined,
  stop: () => undefined,
  press: () => undefined,
};

function setup(
  access: FakeAccess | null | "reject" = fakeAccess([], []),
  stored: Record<string, string> = {},
  debug = false,
  check: FingerCheck = noCheck,
  onRawNote?: Parameters<typeof createApp>[0]["onRawNote"],
  browserOnly = false,
) {
  const clock = fakeTime();
  const fetches: { url: string; init: RequestInit | undefined }[] = [];
  const tree = {
    state: { effect: "rainbow" } as unknown,
    mode: "ok" as string,
  };
  const fakeFetch: FetchLike = (url, init) => {
    fetches.push({ url, init });
    if (tree.mode === "down") return Promise.reject(new TypeError("blocked"));
    if (tree.mode === "hang") return new Promise(() => undefined);
    const ok = tree.mode === "ok";
    return Promise.resolve({ ok, json: () => Promise.resolve(tree.state) });
  };
  const views: View[] = [];
  const panels: (MonitorView | null)[] = [];
  const downloads: { filename: string; text: string }[] = [];
  const counts: number[] = [];
  const targets: (readonly number[])[] = [];
  const indexes: number[] = [];
  const hands: (HandCue | null)[] = [];
  const data: Record<string, string> = { ...stored };
  const synthCalls: string[] = [];
  const synth: Synth = {
    noteOn: (pitch, delay) =>
      synthCalls.push(`on ${String(pitch)} ${String(delay)}`),
    noteOff: (pitch, delay) =>
      synthCalls.push(`off ${String(pitch)} ${String(delay)}`),
    stopAll: () => synthCalls.push("stopAll"),
  };
  const bus = createBus();
  const notes: NoteEvent[] = [];
  bus.subscribe((event) => notes.push(event));
  const storage: StorageLike = {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
  const requestMidi =
    access === null
      ? null
      : () =>
          access === "reject"
            ? Promise.reject(new Error("denied"))
            : Promise.resolve(access);
  const toasts: string[] = [];
  const hostCommands: string[] = [];
  const app = createApp({
    onRawNote,
    browserOnly,
    onToast: (text) => toasts.push(text),
    onControl: (command) => hostCommands.push(command),
    requestMidi,
    storage,
    songs: SONGS,
    synth,
    clock,
    fetch: fakeFetch,
    schedule: clock.schedule,
    bus,
    render: (view) => views.push(view),
    onMidiIn: (count) => counts.push(count),
    onTarget: (pitches) => targets.push(pitches),
    onNoteIndex: (index) => indexes.push(index),
    onHand: (cue) => hands.push(cue),
    check,
    debug,
    renderMonitor: (view) => panels.push(view),
    download: (filename, text) => downloads.push({ filename, text }),
  });
  return {
    app,
    toasts,
    hostCommands,
    views,
    panels,
    downloads,
    panel: () => panels.at(-1) ?? null,
    at: (ms: number) => {
      clock.advance(ms - clock.now());
    },
    fetches,
    tree,
    clock,
    bus,
    counts,
    targets,
    indexes,
    hands,
    notes,
    data,
    synthCalls,
    last: () => views.at(-1) as View,
    advance: (ms: number) => {
      for (let spent = 0; spent < ms; spent += 50) {
        clock.advance(50);
        app.tick();
      }
    },
  };
}

it("updates the keyboard and game before assigning the original MIDI stamp", async () => {
  const input = fakeInput();
  const order: string[] = [];
  const check = {
    ...noCheck,
    press: (note: number, expected: unknown, stamp: number) => {
      order.push(`check ${String(stamp)}`);
    },
  };
  const test = setup(
    fakeAccess([input], []),
    {},
    false,
    check,
    (_, stamp, raw, dispatch, updated) => {
      expect([stamp, raw, dispatch, updated]).toEqual([17, 17, 20, 20]);
      expect(test.notes).toHaveLength(1);
      expect(test.indexes.length).toBeGreaterThan(1);
      order.push("assign");
    },
  );
  await test.app.start("cicha-noc");
  test.at(20);
  input.onmidimessage?.({ data: Uint8Array.of(144, 60, 80), timeStamp: 17 });
  expect(order).toEqual(["assign", "check 17"]);
});

const connected = () => {
  const output = fakeOutput();
  const access = fakeAccess([fakeInput()], [output]);
  return { access, output };
};

it("does not send note requests during browser-only play", async () => {
  const { app, bus, fetches } = setup(
    null,
    {},
    false,
    noCheck,
    undefined,
    true,
  );
  await app.start("cicha-noc");
  app.setTree(true);
  bus.emit({ type: "noteOn", note: 67, velocity: 90 });
  expect(fetches).toEqual([]);
});

describe("app start", () => {
  it("opens a known song in 3D without saving the view preference", async () => {
    const { app, last, data } = setup(null);
    await app.start("cicha-noc");
    expect(last()).toMatchObject({ screen: "play", handView: true });
    expect(data[OPTIONS_KEY]).toBeUndefined();
  });

  it("stays on the home screen for an unknown song", async () => {
    const { app, last } = setup(null);
    await app.start("missing");
    expect(last().screen).toBe("home");
  });

  it("shows the Polish message when Web MIDI is missing", async () => {
    const { app, last } = setup(null);
    await app.start();
    expect(last().message).toBe(
      "Ta przeglądarka nie obsługuje MIDI. Użyj Chrome lub Edge.",
    );
    expect(last().chip).toBeNull();
  });

  it("shows the connected keyboard", async () => {
    const { app, last } = setup(connected().access);
    await app.start();
    expect(last().chip).toBe("Klawiatura podłączona: GO:KEYS");
  });

  it("shows no keyboard when there are no ports", async () => {
    const { app, last } = setup();
    await app.start();
    expect(last().chip).toBe("Brak klawiatury MIDI");
  });

  it("shows no keyboard when the permission is denied", async () => {
    const { app, last } = setup("reject");
    await app.start();
    expect(last().chip).toBe("Brak klawiatury MIDI");
  });

  it("follows connect and disconnect", async () => {
    const input = fakeInput();
    const output = fakeOutput();
    const access = fakeAccess([input], [output]);
    const { app, last } = setup(access);
    await app.start();
    input.state = "disconnected";
    output.state = "disconnected";
    access.fireStateChange();
    expect(last().chip).toBe("Brak klawiatury MIDI");
    input.state = "connected";
    output.state = "connected";
    access.fireStateChange();
    expect(last().chip).toBe("Klawiatura podłączona: GO:KEYS");
  });

  it("draws the same view only once", async () => {
    const { app, views } = setup(connected().access);
    await app.start();
    const count = views.length;
    app.tick();
    app.tick();
    expect(views).toHaveLength(count);
  });
});

describe("app probe", () => {
  it("ignores the probe button without an output", async () => {
    const access = fakeAccess([fakeInput()], []);
    const { app, last } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    expect(last().screen).toBe("home");
  });

  it("finds channel 3 and saves it", async () => {
    const { access, output } = connected();
    const { app, last, advance, data } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    expect(last().screen).toBe("probe");
    expect(last().big).toBe("1");
    advance(2000);
    expect(last().big).toBe("3");
    app.dispatch("heard");
    advance(2200);
    expect(last().question).toBe("Czy słyszysz trzy dźwięki?");
    app.dispatch("yes");
    expect(data[OUT_CHANNEL_KEY]).toBe("3");
    expect(last().message).toBe("Zapisano kanał 3.");
    const noteOns = output.sent
      .filter(([status]) => (status ?? 0) >= 0x90 && (status ?? 0) < 0xa0)
      .map(([status, note, velocity]) => [status, note, velocity]);
    expect(noteOns.slice(0, 3)).toEqual([
      [0x90, 60, 90],
      [0x91, 60, 90],
      [0x92, 60, 90],
    ]);
    expect(noteOns.slice(3).map(([status]) => status)).toEqual([
      0x92, 0x92, 0x92,
    ]);
  });

  it("does not save on No and starts again at channel 1", async () => {
    const { access } = connected();
    const { app, last, advance, data } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    advance(1000);
    app.dispatch("heard");
    advance(2200);
    app.dispatch("no");
    advance(100);
    expect(last().big).toBe("1");
    expect(data[OUT_CHANNEL_KEY]).toBeUndefined();
  });

  it("goes back home and stops the note", async () => {
    const { access, output } = connected();
    const { app, views, last } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    const before = views.length;
    app.dispatch("back");
    expect(views.slice(before).map((view) => view.screen)).toEqual(["home"]);
    expect(last().screen).toBe("home");
    expect(output.sent).toEqual([
      [0x90, 60, 90],
      [0x80, 60, 0],
    ]);
  });

  it("does not send notes after the output is gone", async () => {
    const { access, output } = connected();
    const { app, advance } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    output.state = "disconnected";
    access.fireStateChange();
    const before = output.sent.length;
    advance(1000);
    expect(output.sent).toHaveLength(before);
  });

  it("does not tick the probe on the home screen", async () => {
    const { access, output } = connected();
    const { app, advance } = setup(access);
    await app.start();
    advance(3000);
    expect(output.sent).toEqual([]);
  });
});

function recordedEvents(file: string): { t: number; data: number[] }[] {
  const result = validateRecording(
    JSON.parse(readFileSync(`test/fixtures/midi/${file}.json`, "utf8")),
  );
  if (!result.ok) throw new Error(result.error);
  return result.recording.events;
}

describe("app MIDI input counter", () => {
  it("counts the messages of the replayed scale", async () => {
    const input = fakeInput();
    const { app, counts } = setup(fakeAccess([input], []));
    await app.start();
    for (const event of recordedEvents("scale-c-major")) input.emit(event.data);
    expect(counts).toHaveLength(16);
    expect(counts.at(-1)).toBe(16);
  });

  it("counts the wrong notes too", async () => {
    const input = fakeInput();
    const { app, counts } = setup(fakeAccess([input], []));
    await app.start();
    for (const event of recordedEvents("wrong-notes")) input.emit(event.data);
    expect(counts.at(-1)).toBe(10);
  });

  it("counts nothing before a keyboard is connected", async () => {
    const { app, counts } = setup();
    await app.start();
    expect(counts).toEqual([]);
  });

  it("follows the input after a reconnect", async () => {
    const input = fakeInput();
    const access = fakeAccess([input], []);
    const { app, counts } = setup(access);
    await app.start();
    input.state = "disconnected";
    access.fireStateChange();
    input.emit([0x90, 60, 90]);
    expect(counts).toEqual([]);
    input.state = "connected";
    access.fireStateChange();
    input.emit([0x90, 60, 90]);
    expect(counts).toEqual([1]);
  });
});

describe("app note bus", () => {
  it("turns the replayed scale into note events", async () => {
    const input = fakeInput();
    const { app, notes } = setup(fakeAccess([input], []));
    await app.start();
    for (const event of recordedEvents("scale-c-major")) input.emit(event.data);
    expect(notes).toHaveLength(16);
    expect(notes.slice(0, 2)).toEqual([
      { type: "noteOn", note: 60, velocity: 90 },
      { type: "noteOff", note: 60, velocity: 0 },
    ]);
  });

  it("gives the wrong notes to the bus too", async () => {
    const input = fakeInput();
    const { app, notes } = setup(fakeAccess([input], []));
    await app.start();
    for (const event of recordedEvents("wrong-notes")) input.emit(event.data);
    const pitches = notes.filter((e) => e.type === "noteOn").map((e) => e.note);
    expect(pitches).toEqual([61, 63, 66, 68, 70]);
  });

  it("gives nothing to the bus for other MIDI messages", async () => {
    const input = fakeInput();
    const { app, notes, counts } = setup(fakeAccess([input], []));
    await app.start();
    input.emit([0xb0, 64, 127]);
    expect(counts).toEqual([1]);
    expect(notes).toEqual([]);
  });
});

describe("app on-screen keyboard (PRD D22)", () => {
  it("shows the keyboard when no MIDI input is connected", async () => {
    const { app, last } = setup();
    await app.start();
    expect(last().keyboardVisible).toBe(true);
  });

  it("shows the keyboard when Web MIDI is missing", async () => {
    const { app, last } = setup(null);
    await app.start();
    expect(last().keyboardVisible).toBe(true);
  });

  it("hides the keyboard when a MIDI input is connected", async () => {
    const { app, last } = setup(connected().access);
    await app.start();
    expect(last().keyboardVisible).toBe(false);
  });

  it("follows connect and disconnect while there is no choice", async () => {
    const input = fakeInput();
    const access = fakeAccess([input], []);
    const { app, last } = setup(access);
    await app.start();
    input.state = "disconnected";
    access.fireStateChange();
    expect(last().keyboardVisible).toBe(true);
    input.state = "connected";
    access.fireStateChange();
    expect(last().keyboardVisible).toBe(false);
  });

  it("the switch shows a hidden keyboard and saves the choice", async () => {
    const { app, last, data } = setup(connected().access);
    await app.start();
    app.dispatch("toggleKeyboard");
    expect(last().keyboardVisible).toBe(true);
    expect(last().keyboardSwitch?.checked).toBe(true);
    expect(data[SHOW_KEYBOARD_KEY]).toBe("true");
  });

  it("the switch hides the keyboard when no MIDI input is connected", async () => {
    const { app, last, data } = setup();
    await app.start();
    app.dispatch("toggleKeyboard");
    expect(last().keyboardVisible).toBe(false);
    expect(data[SHOW_KEYBOARD_KEY]).toBe("false");
  });

  it("keeps the choice when the MIDI input changes", async () => {
    const input = fakeInput();
    const access = fakeAccess([input], []);
    const { app, last } = setup(access);
    await app.start();
    app.dispatch("toggleKeyboard");
    input.state = "disconnected";
    access.fireStateChange();
    expect(last().keyboardVisible).toBe(true);
    input.state = "connected";
    access.fireStateChange();
    expect(last().keyboardVisible).toBe(true);
  });

  it("uses the saved choice at start", async () => {
    const { app, last } = setup(connected().access, {
      [SHOW_KEYBOARD_KEY]: "true",
    });
    await app.start();
    expect(last().keyboardVisible).toBe(true);
  });
});

describe("app MIDI monitor (PRD D21)", () => {
  it("is hidden by default", async () => {
    const { app, panel } = setup(connected().access);
    await app.start();
    expect(panel()).toBeNull();
  });

  it("is shown at start with the debug parameter", async () => {
    const { app, panel } = setup(connected().access, {}, true);
    await app.start();
    expect(panel()?.title).toBe("Monitor MIDI");
  });

  it("opens and closes with the toggle", async () => {
    const { app, panel } = setup(connected().access);
    await app.start();
    app.dispatch("toggleMonitor");
    expect(panel()).not.toBeNull();
    app.dispatch("toggleMonitor");
    expect(panel()).toBeNull();
  });

  it("shows the ports and the saved output channel", async () => {
    const { app, panel } = setup(connected().access, {
      [OUT_CHANNEL_KEY]: "4",
    });
    await app.start();
    app.dispatch("toggleMonitor");
    expect(panel()?.ports).toBe("Wejście: GO:KEYS | Wyjście: GO:KEYS");
    expect(panel()?.channel).toBe("Kanał wyjściowy: 4");
  });

  it("shows the default channel and no ports without a device", async () => {
    const { app, panel } = setup(fakeAccess([], []), {}, true);
    await app.start();
    expect(panel()?.ports).toBe("Wejście: brak | Wyjście: brak");
    expect(panel()?.channel).toBe("Kanał wyjściowy: 1");
  });

  it("lists the replayed scale, also while hidden", async () => {
    const input = fakeInput();
    const { app, panel } = setup(fakeAccess([input], []));
    await app.start();
    for (const event of recordedEvents("scale-c-major")) input.emit(event.data);
    app.dispatch("toggleMonitor");
    const lines = panel()?.lines ?? [];
    expect(lines).toHaveLength(16);
    expect(lines.at(-1)).toBe("0.00 IN Note On ch1 C4 v90");
    expect(lines[0]).toBe("0.00 IN Note Off ch1 C5 v0");
  });

  it("updates the panel when a message arrives", async () => {
    const input = fakeInput();
    const { app, panels } = setup(fakeAccess([input], []), {}, true);
    await app.start();
    const before = panels.length;
    input.emit([0x90, 60, 90]);
    expect(panels).toHaveLength(before + 1);
    expect(panels.at(-1)?.lines).toEqual(["0.00 IN Note On ch1 C4 v90"]);
  });

  it("lists the messages that the probe sends as OUT", async () => {
    const { app, panel } = setup(connected().access, {}, true);
    await app.start();
    app.dispatch("openProbe");
    expect(panel()?.lines).toEqual(["0.00 OUT Note On ch1 C4 v90"]);
  });

  it("draws the same panel only once", async () => {
    const { app, panels } = setup(connected().access, {}, true);
    await app.start();
    const count = panels.length;
    app.tick();
    expect(panels).toHaveLength(count);
  });

  it("records the input and downloads a valid recording", async () => {
    const input = fakeInput();
    const { app, panel, downloads, at } = setup(
      fakeAccess([input], []),
      {},
      true,
    );
    await app.start();
    expect(panel()?.buttons.map((b) => b.enabled)).toEqual([
      true,
      false,
      false,
    ]);
    at(5000);
    app.dispatch("record");
    expect(panel()?.status).toBe("Nagrywanie…");
    for (const event of recordedEvents("scale-c-major")) {
      at(5000 + event.t);
      input.emit(event.data);
    }
    app.dispatch("stop");
    expect(panel()?.status).toBeNull();
    expect(panel()?.buttons.map((b) => b.enabled)).toEqual([true, false, true]);
    app.dispatch("download");
    expect(downloads).toHaveLength(1);
    expect(downloads[0]?.filename).toBe("monitor-recording.json");
    const result = validateRecording(JSON.parse(downloads[0]?.text ?? ""));
    expect(result.ok).toBe(true);
    expect(result.ok && result.recording.events).toEqual(
      recordedEvents("scale-c-major"),
    );
  });

  it("downloads nothing before a recording", async () => {
    const { app, downloads } = setup(connected().access, {}, true);
    await app.start();
    app.dispatch("download");
    expect(downloads).toEqual([]);
  });
});

const savedOptions = (data: Record<string, string>) =>
  JSON.parse(data[OPTIONS_KEY] ?? "null") as unknown;

describe("app home form (PRD 4.3)", () => {
  it("starts with the first song and the default options", async () => {
    const { app, last } = setup();
    await app.start();
    expect(last().screen).toBe("home");
    const form = last().home;
    expect(form?.songs.filter((s) => s.selected).map((s) => s.id)).toEqual([
      SONGS[0]?.id,
    ]);
    expect(form?.modes.find((m) => m.selected)?.id).toBe("waitForMe");
    expect(form?.speed.value).toBe(60);
    expect(form?.hints.checked).toBe(true);
  });

  it("selects a song", async () => {
    const { app, last } = setup();
    await app.start();
    app.selectSong("cicha-noc");
    expect(last().home?.songs.find((s) => s.selected)?.label).toBe("Cicha noc");
  });

  it("ignores a song that is not in the list", async () => {
    const { app, last, views } = setup();
    await app.start();
    const count = views.length;
    app.selectSong("unknown");
    expect(views).toHaveLength(count);
    expect(last().home?.songs.find((s) => s.selected)?.id).toBe(SONGS[0]?.id);
  });

  it("saves the mode, the speed and the hints", async () => {
    const { app, last, data } = setup();
    await app.start();
    app.setMode("findColour");
    app.setSpeed(50);
    app.setHints(false);
    expect(last().home?.modes.find((m) => m.selected)?.id).toBe("findColour");
    expect(last().home?.speed.text).toBe("50 %");
    expect(last().home?.hints.checked).toBe(false);
    expect(savedOptions(data)).toEqual({
      mode: "findColour",
      speed: 50,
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

  it("saves the sound and shows it", async () => {
    const { app, last, data } = setup();
    await app.start();
    app.setProgram(73);
    app.setProgram(5);
    expect(last().home?.sounds.find((m) => m.selected)?.id).toBe("73");
    expect(savedOptions(data)).toMatchObject({ program: 73 });
  });

  it("does not save the options before the first change", async () => {
    const { app, data } = setup();
    await app.start();
    expect(data[OPTIONS_KEY]).toBeUndefined();
  });

  it("loads the saved options at start", async () => {
    const stored = { mode: "listen", speed: 35, hints: false };
    const { app, last } = setup(fakeAccess([], []), {
      [OPTIONS_KEY]: JSON.stringify(stored),
    });
    await app.start();
    expect(last().home?.modes.find((m) => m.selected)?.id).toBe("listen");
    expect(last().home?.speed.value).toBe(35);
    expect(last().home?.hints.checked).toBe(false);
  });

  it("does not change the options on the play screen", async () => {
    const { app, last, data } = setup();
    await app.start();
    app.dispatch("play");
    app.setSpeed(30);
    app.setMode("listen");
    app.setHints(false);
    app.selectSong("cicha-noc");
    app.dispatch("back");
    expect(last().home?.speed.value).toBe(DEFAULT_OPTIONS.speed);
    expect(last().home?.songs.find((s) => s.selected)?.id).toBe(SONGS[0]?.id);
    expect(data[OPTIONS_KEY]).toBeUndefined();
  });
});

describe("app screens: home -> play -> done -> home", () => {
  it("shows the title of the chosen song on the play screen", async () => {
    const { app, last } = setup();
    await app.start();
    app.selectSong("cicha-noc");
    app.setMode("findColour");
    app.setSpeed(50);
    app.dispatch("play");
    expect(last().screen).toBe("play");
    expect(last().title).toBe("Cicha noc");
    expect(last().buttons.map((b) => b.label)).toEqual(["Wróć"]);
  });

  it("goes back from the play screen and keeps the choices", async () => {
    const { app, last } = setup();
    await app.start();
    app.selectSong("cicha-noc");
    app.setSpeed(50);
    app.dispatch("play");
    app.dispatch("back");
    expect(last().screen).toBe("home");
    expect(last().home?.songs.find((s) => s.selected)?.id).toBe("cicha-noc");
    expect(last().home?.speed.value).toBe(50);
  });

  it("ends on the done screen and plays again or picks another song", async () => {
    const { app, last } = setup();
    await app.start();
    app.dispatch("play");
    app.dispatch("finish");
    expect(last().screen).toBe("done");
    expect(last().message).toBe("Brawo!");
    app.dispatch("again");
    expect(last().screen).toBe("play");
    app.dispatch("finish");
    app.dispatch("otherSong");
    expect(last().screen).toBe("home");
  });

  it("ignores finish on the home screen", async () => {
    const { app, last } = setup();
    await app.start();
    app.dispatch("finish");
    expect(last().screen).toBe("home");
  });

  it("opens the probe from the home screen and returns home", async () => {
    const { app, last } = setup(connected().access);
    await app.start();
    app.selectSong("cicha-noc");
    app.dispatch("openProbe");
    expect(last().screen).toBe("probe");
    app.dispatch("back");
    expect(last().screen).toBe("home");
    expect(last().home?.songs.find((s) => s.selected)?.id).toBe("cicha-noc");
  });

  it("keeps receiving the replayed scale on the play screen", async () => {
    const input = fakeInput();
    const { app, last, notes } = setup(fakeAccess([input], []));
    await app.start();
    app.dispatch("play");
    for (const event of recordedEvents("scale-c-major")) input.emit(event.data);
    expect(notes).toHaveLength(16);
    expect(last().screen).toBe("play");
  });
});

describe("app mode Poczekaj na mnie", () => {
  const cicha = (id: string) => SONGS.find((song) => song.id === id);

  async function playing(
    options: {
      hints?: boolean;
      speed?: number;
      mode?: Mode;
      song?: string;
    } = {},
  ) {
    const input = fakeInput();
    const harness = setup(fakeAccess([input], []));
    await harness.app.start();
    harness.app.selectSong(options.song ?? "cicha-noc");
    if (options.mode !== undefined) harness.app.setMode(options.mode);
    if (options.hints === false) harness.app.setHints(false);
    if (options.speed !== undefined) harness.app.setSpeed(options.speed);
    harness.app.dispatch("play");
    return { ...harness, input };
  }

  it("has a game of the song on the play screen only", async () => {
    const { app } = await playing();
    const scene = app.frame(0);
    expect(scene?.notes).toHaveLength(cicha("cicha-noc")?.notes.length ?? -1);
    app.dispatch("back");
    expect(app.frame(50)).toBeNull();
  });

  it("has no game on the home screen", async () => {
    const { app } = setup();
    await app.start();
    expect(app.frame(0)).toBeNull();
  });

  it("has a game in the mode Posłuchaj", async () => {
    const { app } = setup();
    await app.start();
    app.setMode("listen");
    app.dispatch("play");
    const song = SONGS[0];
    const first = song?.notes[0]?.start ?? 0;
    const lead = ((first - 3) * 60) / (song?.bpm ?? 1);
    expect(app.frame(0)?.songSec).toBeCloseTo(lead);
  });

  it("has a game in the mode Znajdź kolor", async () => {
    const { app } = await playing({ mode: "findColour" });
    expect(app.frame(0)?.large).toBe(true);
  });

  it("shows every key of the target colour in Znajdź kolor", async () => {
    const { targets } = await playing({ mode: "findColour" });
    expect(targets.at(-1)).toEqual([67, 79]);
  });

  it("accepts Lulajże Jezuniu one octave lower in Znajdź kolor", async () => {
    const { input, last } = await playing({
      mode: "findColour",
      song: "lulajze-jezuniu",
    });
    for (const event of recordedEvents("lulajze-jezuniu-octave-lower")) {
      input.emit(event.data);
    }
    expect(last().message).toBe("Brawo!");
  });

  it("does not accept the song one octave lower in Poczekaj na mnie", async () => {
    const { input, last } = await playing({ song: "lulajze-jezuniu" });
    for (const event of recordedEvents("lulajze-jezuniu-octave-lower")) {
      input.emit(event.data);
    }
    expect(last().message).not.toBe("Brawo!");
  });

  it("shows the target key when the hints are on", async () => {
    const { targets } = await playing();
    expect(targets.at(-1)).toEqual([67]);
  });

  it("shows no target key when the hints are off", async () => {
    const { targets } = await playing({ hints: false });
    expect(targets.at(-1)).toEqual([]);
  });

  it("clears the target key when the song ends", async () => {
    const { app, input, targets } = await playing();
    for (const event of recordedEvents("cicha-noc-correct")) {
      input.emit(event.data);
    }
    expect(targets.at(-1)).toEqual([]);
    app.dispatch("back");
    expect(targets.at(-1)).toEqual([]);
  });

  it("plays Cicha noc from the recording and shows Brawo!", async () => {
    const { input, last, indexes } = await playing();
    for (const event of recordedEvents("cicha-noc-correct")) {
      input.emit(event.data);
    }
    expect(last().screen).toBe("done");
    expect(last().message).toBe("Brawo!");
    expect(indexes.at(-1)).toBe(0);
  });

  it("counts the accepted notes", async () => {
    const { input, indexes } = await playing();
    const ons = recordedEvents("cicha-noc-correct").filter(
      (event) => event.data[0] === 0x90,
    );
    for (const event of ons.slice(0, 3)) input.emit(event.data);
    expect(indexes.at(-1)).toBe(3);
  });

  it("keeps the note index for the wrong notes and shakes the block", async () => {
    const { app, input, last, indexes, at } = await playing();
    app.frame(0);
    at(1234);
    for (const event of recordedEvents("wrong-notes")) input.emit(event.data);
    expect(last().screen).toBe("play");
    expect(new Set(indexes.slice(-6))).toEqual(new Set([0]));
    expect(app.frame(1300)?.shake).toEqual({ index: 0, startMs: 1234 });
  });

  it("rejects the right colour in another octave", async () => {
    const { app, input, indexes } = await playing();
    input.emit([0x90, 79, 90]);
    expect(indexes.at(-1)).toBe(0);
    expect(app.frame(0)?.shake?.index).toBe(0);
  });

  it("starts again from the first note", async () => {
    const { app, input, last, indexes } = await playing();
    for (const event of recordedEvents("cicha-noc-correct")) {
      input.emit(event.data);
    }
    app.dispatch("again");
    expect(last().screen).toBe("play");
    expect(indexes.at(-1)).toBe(0);
    input.emit([0x90, 67, 90]);
    expect(indexes.at(-1)).toBe(1);
  });

  it("uses the speed of the slider for the fall", async () => {
    const slow = await playing({ speed: 25 });
    slow.app.frame(0);
    const fast = await playing({ speed: 100 });
    fast.app.frame(0);
    const slowSec = slow.app.frame(100)?.songSec ?? 0;
    const fastSec = fast.app.frame(100)?.songSec ?? 0;
    expect(fastSec - slowSec).toBeGreaterThan(0.05);
  });

  it("stops listening to the notes after the game", async () => {
    const { app, input, indexes } = await playing();
    app.dispatch("back");
    const count = indexes.length;
    input.emit([0x90, 67, 90]);
    expect(indexes.at(-1)).toBe(0);
    expect(indexes).toHaveLength(count);
  });
});

describe("app mode Posłuchaj", () => {
  const SONG = SONGS.find((song) => song.id === "cicha-noc");
  const NOTES = SONG?.notes ?? [];

  async function listening(
    options: { output?: boolean; channel?: number; program?: number } = {},
  ) {
    const output = fakeOutput();
    const input = fakeInput();
    const access =
      options.output === false
        ? fakeAccess([input], [])
        : fakeAccess([input], [output]);
    const stored: Record<string, string> =
      options.channel === undefined
        ? {}
        : { [OUT_CHANNEL_KEY]: String(options.channel) };
    const harness = setup(access, stored);
    await harness.app.start();
    harness.app.selectSong("cicha-noc");
    harness.app.setMode("listen");
    harness.app.setSpeed(100);
    if (options.program !== undefined) harness.app.setProgram(options.program);
    harness.app.dispatch("play");
    return { ...harness, output, input };
  }

  const pairs = (channel: number) =>
    NOTES.flatMap((note) => [
      [0x90 + channel - 1, note.pitch, 90],
      [0x80 + channel - 1, note.pitch, 0],
    ]);

  it("plays the song on the output: Program Change, then every note in order", async () => {
    const { output, advance, last } = await listening({ channel: 5 });
    advance(150_000);
    expect(output.sent).toEqual([[0xc4, 0], ...pairs(5), [0xb4, 123, 0]]);
    expect(last().screen).toBe("done");
  });

  it("uses channel 1 until the probe saved a channel", async () => {
    const { output, advance } = await listening();
    advance(100);
    expect(output.sent[0]).toEqual([0xc0, 0]);
  });

  it("sends the chosen program", async () => {
    const { output, advance } = await listening({ program: 10 });
    advance(100);
    expect(output.sent[0]).toEqual([0xc0, 10]);
  });

  it("shows the blocks in sync with the clock", async () => {
    const { app, advance } = await listening();
    advance(1000);
    const first = NOTES[0]?.start ?? 0;
    expect(app.frame(1000)?.songSec).toBeCloseTo((first - 3) * 0.75 + 0.95);
  });

  it("sends the first note ahead with a timestamp", async () => {
    const stamps: (number | undefined)[] = [];
    const output = fakeOutput();
    output.send = (_data, timestamp) => stamps.push(timestamp);
    const harness = setup(fakeAccess([fakeInput()], [output]));
    await harness.app.start();
    harness.app.setMode("listen");
    harness.app.setSpeed(100);
    harness.app.dispatch("play");
    harness.advance(100);
    expect(stamps[0]).toBe(50);
  });

  it("ends the sound when the user goes back", async () => {
    const { app, output, advance, last } = await listening();
    advance(2500);
    app.dispatch("back");
    expect(last().screen).toBe("home");
    expect(output.sent.slice(-2)).toEqual([
      [0x80, NOTES[0]?.pitch ?? 0, 0],
      [0xb0, 123, 0],
    ]);
    const count = output.sent.length;
    advance(10_000);
    expect(output.sent).toHaveLength(count);
  });

  it("ignores the keys of the keyboard", async () => {
    const { app, input, advance, last } = await listening();
    advance(100);
    input.emit([0x90, NOTES[0]?.pitch ?? 0, 90]);
    expect(app.frame(100)).not.toBeNull();
    expect(last().screen).toBe("play");
  });

  it("plays on the synth when no output is connected", async () => {
    const { synthCalls, advance } = await listening({ output: false });
    advance(2300);
    expect(synthCalls).toEqual([`on ${String(NOTES[0]?.pitch)} 50`]);
  });

  it("stops the synth when the user goes back", async () => {
    const { app, synthCalls, advance } = await listening({ output: false });
    advance(2300);
    app.dispatch("back");
    expect(synthCalls.at(-1)).toBe("stopAll");
  });

  it("plays again from the start", async () => {
    const { app, output, advance } = await listening();
    advance(150_000);
    output.sent.length = 0;
    app.dispatch("again");
    advance(100);
    expect(output.sent[0]).toEqual([0xc0, 0]);
  });
});

describe("app hand view (issue 34)", () => {
  async function handPlaying(options: {
    handView?: boolean;
    mode?: Mode;
    fingering?: FingeringMethod;
  }) {
    const input = fakeInput();
    const harness = setup(fakeAccess([input], []));
    await harness.app.start();
    harness.app.selectSong("cicha-noc");
    if (options.handView !== undefined)
      harness.app.setHandView(options.handView);
    if (options.mode !== undefined) harness.app.setMode(options.mode);
    if (options.fingering !== undefined)
      harness.app.setFingering(options.fingering);
    harness.app.dispatch("play");
    return { ...harness, input };
  }

  it("is on by default and the home screen has the option", async () => {
    const { app, last } = setup();
    await app.start();
    expect(last().home?.handView).toEqual({
      label: "Pokaż ułożenie rąk",
      checked: true,
    });
    app.dispatch("play");
    expect(last().handView).toBe(true);
  });

  it("saves the choice and loads it at start", async () => {
    const { app, last, data } = setup();
    await app.start();
    app.setHandView(true);
    expect(last().home?.handView.checked).toBe(true);
    expect(savedOptions(data)).toMatchObject({ handView: true });
    const again = setup(fakeAccess([], []), data);
    await again.app.start();
    expect(again.last().home?.handView.checked).toBe(true);
  });

  it("shows the hand view on the play screen only", async () => {
    const { app, last } = await handPlaying({ handView: true });
    expect(last().handView).toBe(true);
    app.dispatch("back");
    expect(last().handView).toBe(false);
  });

  it("gives no hand cue with the option off", async () => {
    const { input, hands, app } = await handPlaying({ handView: false });
    for (const event of recordedEvents("cicha-noc-correct")) {
      input.emit(event.data);
    }
    expect(hands.every((cue) => cue === null)).toBe(true);
    expect(app.frame(0)).toBeNull();
  });

  it("starts on the first note and shows its finger on the block", async () => {
    const { hands, app } = await handPlaying({ handView: true });
    expect(hands.at(-1)).toMatchObject({ pitch: 67, position: 4, finger: 3 });
    expect(app.frame(0)?.finger).toEqual({ index: 0, number: 3 });
  });

  it("follows the replayed song: stays in a position, moves when needed", async () => {
    const { input, hands } = await handPlaying({ handView: true });
    for (const event of recordedEvents("cicha-noc-correct")) {
      input.emit(event.data);
    }
    const steps = hands
      .filter((cue) => cue !== null)
      .filter((cue, at, all) => cue.index !== all[at - 1]?.index)
      .slice(0, 5)
      .map((cue) => [cue.pitch, cue.position, cue.finger]);
    expect(steps).toEqual([
      [67, 4, 3],
      [69, 4, 4],
      [67, 4, 3],
      [64, 4, 1],
      [67, 4, 3],
    ]);
    expect(hands.at(-1)).toBeNull();
  });

  it("keeps the expected key and finger after a wrong key", async () => {
    const { input, hands, app } = await handPlaying({ handView: true });
    const before = hands.at(-1);
    for (const event of recordedEvents("wrong-notes")) input.emit(event.data);
    expect(hands.at(-1)).toEqual(before);
    expect(app.frame(0)?.finger).toEqual({ index: 0, number: 3 });
  });

  it("goes to the top position for the high notes of Przybieżeli", async () => {
    const input = fakeInput();
    const { app, hands } = setup(fakeAccess([input], []));
    await app.start();
    app.selectSong("przybiezeli-do-betlejem");
    app.setHandView(true);
    app.dispatch("play");
    const positions = new Set<number>();
    for (const event of recordedEvents("przybiezeli-do-betlejem-correct")) {
      input.emit(event.data);
      const cue = hands.at(-1);
      if (cue) positions.add(cue.position);
    }
    expect([...positions].sort()).toEqual([1, 2, 3]);
  });

  it("shows the finger in the mode Posłuchaj as the notes sound", async () => {
    const { app, hands, advance } = await handPlaying({
      handView: true,
      mode: "listen",
    });
    app.setSpeed(100);
    expect(hands.at(-1)).toMatchObject({ index: 0 });
    app.frame(0);
    advance(8000);
    expect(hands.some((cue) => cue?.index === 3)).toBe(true);
  });
});

describe("app fingering method (issue 56)", () => {
  async function playing(fingering: FingeringMethod) {
    const input = fakeInput();
    const harness = setup(fakeAccess([input], []));
    await harness.app.start();
    harness.app.selectSong("cicha-noc");
    harness.app.setHandView(true);
    harness.app.setFingering(fingering);
    harness.app.dispatch("play");
    return { ...harness, input };
  }

  it("has the setting Palcowanie, one hand by default, and saves the choice", async () => {
    const { app, last, data } = setup();
    await app.start();
    const selected = () =>
      last().home?.fingerings.find((item) => item.selected)?.id;
    expect(selected()).toBe("oneHand");
    app.setFingering("twoHands");
    expect(selected()).toBe("twoHands");
    expect(savedOptions(data)).toMatchObject({ fingering: "twoHands" });
    const again = setup(fakeAccess([], []), data);
    await again.app.start();
    expect(again.last().home?.fingerings.find((i) => i.selected)?.id).toBe(
      "twoHands",
    );
  });

  it("gives every note a hand and a finger when the hands play in turn", async () => {
    const { input, hands } = await playing("twoHands");
    for (const event of recordedEvents("cicha-noc-correct")) {
      input.emit(event.data);
    }
    const cues = new Map<number, HandCue>();
    for (const cue of hands) if (cue) cues.set(cue.index, cue);
    expect(cues.size).toBe(songById("cicha-noc").notes.length);
    const letters = new Set([...cues.values()].map((cue) => cue.hand));
    expect(letters).toEqual(new Set(["L", "R"]));
    for (const cue of cues.values()) expect(cue.finger).not.toBeNull();
  });

  it("shows the hand on the block of the current note", async () => {
    const { app, hands } = await playing("twoHands");
    expect(hands.at(-1)).toMatchObject({ hand: "L", finger: 2 });
    expect(app.frame(0)?.finger).toEqual({ index: 0, number: 2, hand: "L" });
  });

  it("gives no finger and no hand without fingers, in every mode", async () => {
    for (const mode of ["waitForMe", "findColour", "listen"] as const) {
      const input = fakeInput();
      const { app, hands } = setup(fakeAccess([input], []));
      await app.start();
      app.selectSong("cicha-noc");
      app.setHandView(true);
      app.setFingering("none");
      app.setMode(mode);
      app.dispatch("play");
      for (const event of recordedEvents("cicha-noc-correct")) {
        input.emit(event.data);
      }
      expect(hands.every((cue) => cue === null)).toBe(true);
      expect(app.frame(0)?.finger ?? null).toBeNull();
    }
  });

  it("keeps the method on the play screen", async () => {
    const { app, last } = await playing("twoHands");
    app.setFingering("none");
    expect(last().screen).toBe("play");
  });
});

describe("app finger check (issue 36)", () => {
  function fakeCheck() {
    const calls: string[] = [];
    const presses: { pitch: number; expected: unknown }[] = [];
    const check: FingerCheck = {
      start: (range) =>
        calls.push(`start ${String(range.low)} ${String(range.high)}`),
      stop: () => calls.push("stop"),
      press: (pitch, expected) => presses.push({ pitch, expected }),
    };
    return { check, calls, presses };
  }

  async function ready(
    options: { available?: boolean; on?: boolean; mode?: Mode } = {},
  ) {
    const fake = fakeCheck();
    const input = fakeInput();
    const harness = setup(fakeAccess([input], []), {}, false, fake.check);
    await harness.app.start();
    if (options.available !== false) harness.app.setCameraAvailable(true);
    if (options.on !== false) harness.app.setCameraCheck(true);
    if (options.mode !== undefined) harness.app.setMode(options.mode);
    harness.app.selectSong("cicha-noc");
    return { ...harness, ...fake, input };
  }

  it("shows the switch only with a camera, off by default", async () => {
    const { app, last } = setup();
    await app.start();
    expect(last().home?.cameraCheck).toBeNull();
    app.setCameraAvailable(true);
    expect(last().home?.cameraCheck).toEqual({
      label: "Sprawdzaj palce kamerą",
      checked: false,
    });
  });

  it("saves the choice and loads it at start", async () => {
    const { data } = await ready();
    expect(savedOptions(data)).toMatchObject({ cameraCheck: true });
    const again = setup(fakeAccess([], []), data);
    await again.app.start();
    again.app.setCameraAvailable(true);
    expect(again.last().home?.cameraCheck?.checked).toBe(true);
  });

  it("starts the camera with the song range when the game starts, stops it when it ends", async () => {
    const { app, calls } = await ready();
    expect(calls).toEqual([]);
    app.dispatch("play");
    expect(calls.at(-1)).toMatch(/^start \d+ \d+$/);
    app.dispatch("back");
    expect(calls.at(-1)).toBe("stop");
    app.dispatch("play");
    app.dispatch("finish");
    expect(calls.at(-1)).toBe("stop");
  });

  it("does not start the camera with the option off, without a camera, or when listening", async () => {
    for (const options of [
      { on: false },
      { available: false },
      { mode: "listen" as const },
    ]) {
      const { app, calls } = await ready(options);
      app.dispatch("play");
      expect(calls.filter((call) => call.startsWith("start"))).toEqual([]);
    }
  });

  it("gives each note on with the finger expected for that note", async () => {
    const { app, input, presses } = await ready({ mode: "waitForMe" });
    app.dispatch("play");
    for (const event of recordedEvents("cicha-noc-correct").slice(0, 4)) {
      input.emit(event.data);
    }
    expect(presses.map((press) => press.pitch)).toEqual([67, 69]);
    expect(presses.map((press) => press.expected)).toEqual([
      { hand: null, finger: 3 },
      { hand: null, finger: 4 },
    ]);
  });

  it("shows finger numbers on the blocks while the check is on, without the hand view", async () => {
    const { app, last } = await ready();
    app.setHandView(false);
    app.dispatch("play");
    expect(app.frame(0)?.finger).toEqual({ index: 0, number: 3 });
    expect(last().handView).toBe(false);
  });

  it("does not force finger numbers when the check cannot run", async () => {
    for (const options of [{ available: false }, { mode: "listen" as const }]) {
      const { app } = await ready(options);
      app.setHandView(false);
      app.dispatch("play");
      expect(app.frame(0)?.finger).toBeNull();
    }
  });
});

describe("app Christmas tree (issue 59)", () => {
  const TREE = "http://192.168.20.12";
  const CMD = `${TREE}/api/cmd`;
  const STATE = `${TREE}/api/state`;

  const settle = async (
    harness: { clock: { advance: (ms: number) => void } },
    ms = 100,
  ): Promise<void> => {
    let spent = 0;
    do {
      harness.clock.advance(Math.min(10, ms - spent));
      for (let step = 0; step < 12; step += 1) await Promise.resolve();
      spent += 10;
    } while (spent < ms);
  };

  async function ready(on = true, mode: Mode = "waitForMe") {
    const input = fakeInput();
    const harness = setup(fakeAccess([input], []));
    await harness.app.start();
    harness.app.setMode(mode);
    harness.app.selectSong("cicha-noc");
    if (on) harness.app.setTree(true);
    return { ...harness, input };
  }

  async function replayFixture(
    harness: Awaited<ReturnType<typeof ready>>,
    file: string,
    limit = Infinity,
  ): Promise<void> {
    let previous = 0;
    for (const event of recordedEvents(file).slice(0, limit)) {
      harness.clock.advance(event.t - previous);
      previous = event.t;
      harness.input.emit(event.data);
      await settle(harness, 0);
    }
  }

  const bodies = (harness: { fetches: { init?: RequestInit }[] }) =>
    harness.fetches.map((fetch) => fetch.init?.body).filter(Boolean);

  describe("settings", () => {
    it("shows the section with the switch off and the default address", async () => {
      const { app, last } = setup();
      await app.start();
      expect(last().home?.tree).toMatchObject({
        heading: "Choinka",
        toggle: { label: "Świeć choinką", checked: false },
        addressLabel: "Adres choinki",
        address: "192.168.20.12",
        checkLabel: "Sprawdź połączenie",
        status: null,
      });
    });

    it("saves the switch and the address and loads them at start", async () => {
      const { app, data } = setup();
      await app.start();
      app.setTree(true);
      app.setTreeAddress("http://choinka.local:8080/");
      expect(savedOptions(data)).toMatchObject({
        tree: true,
        treeAddress: "choinka.local:8080",
      });
      const again = setup(fakeAccess([], []), data);
      await again.app.start();
      expect(again.last().home?.tree.toggle.checked).toBe(true);
      expect(again.last().home?.tree.address).toBe("choinka.local:8080");
    });

    it("loads options saved before the tree existed", async () => {
      const old = JSON.stringify({ mode: "listen", speed: 80, hints: false });
      const { app, last } = setup(fakeAccess([], []), { [OPTIONS_KEY]: old });
      await app.start();
      expect(last().home?.tree.toggle.checked).toBe(false);
      expect(last().home?.tree.address).toBe("192.168.20.12");
      expect(last().home?.speed.value).toBe(80);
    });

    it.each(["", "https://tree", "a b"])(
      "rejects the address %j and keeps the old one",
      async (text) => {
        const { app, last, data } = setup();
        await app.start();
        app.setTreeAddress(text);
        expect(last().home?.tree.status).toBe("Nieprawidłowy adres choinki");
        expect(last().home?.tree.address).toBe("192.168.20.12");
        expect(data[OPTIONS_KEY]).toBeUndefined();
      },
    );

    it("does not redraw when a good address is typed", async () => {
      const { app, views } = setup();
      await app.start();
      const before = views.length;
      app.setTreeAddress("10.0.0.5");
      expect(views).toHaveLength(before);
    });
  });

  describe("check", () => {
    it("gets the state, shows the wait and then the result", async () => {
      const harness = await ready(false);
      harness.app.checkTree("192.168.20.12");
      expect(harness.last().home?.tree.status).toBe("Sprawdzam połączenie…");
      await settle(harness);
      expect(harness.last().home?.tree.status).toBe("Połączono z choinką");
      expect(harness.fetches.map((fetch) => fetch.url)).toEqual([STATE]);
      expect(harness.fetches[0]?.init?.method).toBeUndefined();
    });

    it("works when the switch is off and uses the typed address", async () => {
      const harness = await ready(false);
      harness.app.checkTree("http://tree.lan:81");
      await settle(harness);
      expect(harness.fetches[0]?.url).toBe("http://tree.lan:81/api/state");
      expect(savedOptions(harness.data)).toMatchObject({
        treeAddress: "tree.lan:81",
        tree: false,
      });
    });

    it("shows a short message for an error status", async () => {
      const harness = await ready(false);
      harness.tree.mode = "error";
      harness.app.checkTree("192.168.20.12");
      await settle(harness);
      expect(harness.last().home?.tree.status).toBe(
        "Choinka odpowiedziała błędem",
      );
    });

    it("asks the parent to allow the local network when the browser blocks it", async () => {
      const harness = await ready(false);
      harness.tree.mode = "down";
      harness.app.checkTree("192.168.20.12");
      await settle(harness);
      expect(harness.last().home?.tree.status).toContain(
        "Zezwól na dostęp do sieci lokalnej w Chrome",
      );
    });

    it("sends no request for a bad address", async () => {
      const harness = await ready(false);
      harness.app.checkTree("https://tree");
      expect(harness.last().home?.tree.status).toBe(
        "Nieprawidłowy adres choinki",
      );
      expect(harness.fetches).toEqual([]);
    });
  });

  describe("notes", () => {
    it("sends no request with the switch off", async () => {
      const harness = await ready(false);
      await replayFixture(harness, "cicha-noc-correct");
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      createKeyboardInput(harness.bus.emit).down(60);
      createComputerKeys(harness.bus.emit).down({
        code: "KeyZ",
        repeat: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
      });
      await settle(harness, 2000);
      expect(harness.fetches).toEqual([]);
    });

    it("sends one note command for each note on of a recorded song", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      const notes = bodies(harness).filter((body) =>
        String(body).startsWith("note"),
      );
      expect(notes).toHaveLength(42);
      expect(notes.slice(0, 4)).toEqual([
        "note 0.231 29b6f6 600 0.71",
        "note 0.385 3949ab 600 0.71",
        "note 0.231 29b6f6 600 0.71",
        "note 0 fdd835 600 0.71",
      ]);
      const first = harness.fetches.find((fetch) => fetch.url === CMD);
      expect(first?.init?.method).toBe("POST");
      expect(first?.init?.headers).toEqual({ "Content-Type": "text/plain" });
    });

    it("sends the note from the on-screen keyboard and the computer keyboard with the default velocity", async () => {
      const harness = await ready();
      createKeyboardInput(harness.bus.emit).down(77);
      await settle(harness, 100);
      createComputerKeys(harness.bus.emit).down({
        code: "KeyZ",
        repeat: false,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
      });
      await settle(harness, 100);
      expect(bodies(harness)).toEqual([
        "note 1 43a047 600 0.71",
        "note 0 e53935 600 0.71",
      ]);
    });

    it("scales the strength with the velocity of the key", async () => {
      const harness = await ready();
      harness.input.emit([0x90, 70, 127]);
      await settle(harness, 100);
      harness.input.emit([0x90, 70, 20]);
      await settle(harness, 100);
      expect(bodies(harness)).toEqual([
        "note 0.462 37474f 600 1",
        "note 0.462 37474f 600 0.4",
      ]);
    });

    it("sends no command for a note off", async () => {
      const harness = await ready();
      harness.input.emit([0x80, 70, 0]);
      await settle(harness, 200);
      expect(harness.fetches).toEqual([]);
    });

    it("sends at most 20 notes each second and keeps at most one request open", async () => {
      const harness = await ready();
      let open = 0;
      let most = 0;
      const stamps: number[] = [];
      const original = harness.fetches.push.bind(harness.fetches);
      harness.fetches.push = (...items) => {
        open += 1;
        most = Math.max(most, open);
        stamps.push(harness.clock.now());
        queueMicrotask(() => {
          open -= 1;
        });
        return original(...items);
      };
      for (let index = 0; index < 100; index += 1) {
        harness.input.emit([0x90, 60 + (index % 12), 90]);
        await settle(harness, 10);
      }
      await settle(harness, 1000);
      expect(stamps.length).toBeGreaterThan(10);
      expect(stamps.length).toBeLessThan(100);
      expect(most).toBe(1);
      for (const stamp of stamps) {
        const inWindow = stamps.filter((s) => s >= stamp && s < stamp + 1000);
        expect(inWindow.length).toBeLessThanOrEqual(20);
      }
    });

    it("keeps every note when many notes come at once", async () => {
      const harness = await ready();
      for (let pitch = 60; pitch < 70; pitch += 1) {
        harness.input.emit([0x90, pitch, 90]);
      }
      await settle(harness, 1000);
      const pitches = bodies(harness).map((body) => String(body).split(" ")[1]);
      expect(pitches).toHaveLength(10);
    });
  });

  describe("errors", () => {
    it("shows one warning when the tree does not answer and stays silent after", async () => {
      const harness = await ready();
      harness.tree.mode = "down";
      expect(harness.last().warning).toBeNull();
      harness.input.emit([0x90, 64, 90]);
      await settle(harness);
      const shown = harness.views.length;
      expect(harness.last().warning).toBe(
        "Choinka nie odpowiada. Gra działa dalej.",
      );
      for (let index = 0; index < 5; index += 1) {
        harness.input.emit([0x90, 65, 90]);
        await settle(harness);
      }
      expect(harness.fetches.length).toBeGreaterThan(2);
      expect(harness.views).toHaveLength(shown);
    });

    it("shows the warning again after a good check", async () => {
      const harness = await ready();
      harness.tree.mode = "down";
      harness.input.emit([0x90, 64, 90]);
      await settle(harness);
      expect(harness.last().warning).not.toBeNull();
      harness.tree.mode = "ok";
      harness.app.checkTree("192.168.20.12");
      await settle(harness);
      expect(harness.last().warning).toBeNull();
      harness.tree.mode = "down";
      harness.input.emit([0x90, 64, 90]);
      await settle(harness);
      expect(harness.last().warning).not.toBeNull();
    });

    it("keeps the warning after a check that fails", async () => {
      const harness = await ready();
      harness.tree.mode = "down";
      harness.input.emit([0x90, 64, 90]);
      await settle(harness);
      harness.app.checkTree("192.168.20.12");
      await settle(harness);
      expect(harness.last().warning).not.toBeNull();
    });

    it("plays on while the tree is down", async () => {
      const harness = await ready();
      harness.tree.mode = "down";
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      expect(harness.last().screen).toBe("done");
    });

    it("plays on while the tree never answers", async () => {
      const harness = await ready();
      harness.tree.mode = "hang";
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      expect(harness.last().screen).toBe("done");
    });
  });

  describe("fireworks", () => {
    const effects = (harness: { fetches: { init?: RequestInit }[] }) =>
      bodies(harness).filter((body) => String(body).startsWith("effect"));

    it("shows fireworks after a good play and restores the effect after 8 s", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      expect(harness.last().screen).toBe("done");
      await settle(harness, 1000);
      expect(effects(harness)).toEqual(["effect fireworks"]);
      const urls = harness.fetches.map((fetch) => fetch.url);
      expect(urls.filter((url) => url === STATE)).toHaveLength(1);
      await settle(harness, 6000);
      expect(effects(harness)).toEqual(["effect fireworks"]);
      await settle(harness, 1500);
      expect(effects(harness)).toEqual(["effect fireworks", "effect rainbow"]);
    });

    it("reads the state before it sends the fireworks", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      await settle(harness, 1000);
      const after = harness.fetches.slice(42);
      expect(after.map((fetch) => fetch.url)).toEqual([STATE, CMD]);
      expect(after[1]?.init?.body).toBe("effect fireworks");
      expect(bodies(harness)[41]).toMatch(/^note /);
    });

    it("restores at once when the player leaves the done screen early", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      await settle(harness, 1000);
      harness.app.dispatch("otherSong");
      await settle(harness, 200);
      expect(effects(harness)).toEqual(["effect fireworks", "effect rainbow"]);
      await settle(harness, 9000);
      expect(effects(harness)).toHaveLength(2);
    });

    it("restores at once when the player starts again", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      await settle(harness, 1000);
      harness.app.dispatch("again");
      await settle(harness, 200);
      expect(effects(harness).at(-1)).toBe("effect rainbow");
    });

    it("sends the fireworks and does not restore when the effect cannot be read", async () => {
      const harness = await ready();
      harness.tree.state = { brightness: 1 };
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      await settle(harness, 10000);
      expect(effects(harness)).toEqual(["effect fireworks"]);
    });

    it("shows no fireworks when more than one quarter of the presses were wrong", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      for (let index = 0; index < 11; index += 1) {
        harness.input.emit([0x90, 61, 90]);
        await settle(harness, 60);
      }
      await replayFixture(harness, "cicha-noc-correct");
      expect(harness.last().screen).toBe("done");
      await settle(harness, 10000);
      expect(effects(harness)).toEqual([]);
    });

    it("shows fireworks when exactly one quarter of the presses were wrong", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      for (let index = 0; index < 10; index += 1) {
        harness.input.emit([0x90, 61, 90]);
        await settle(harness, 60);
      }
      await replayFixture(harness, "cicha-noc-correct");
      await settle(harness, 1000);
      expect(effects(harness)).toEqual(["effect fireworks"]);
    });

    it("counts the mode Posłuchaj as good", async () => {
      const harness = await ready(true, "listen");
      harness.app.dispatch("play");
      harness.advance(120_000);
      await settle(harness, 100);
      expect(harness.last().screen).toBe("done");
      await settle(harness, 1000);
      expect(effects(harness)).toEqual(["effect fireworks"]);
    });

    it("sends nothing with the switch off", async () => {
      const harness = await ready(false);
      harness.app.dispatch("play");
      await replayFixture(harness, "cicha-noc-correct");
      await settle(harness, 10000);
      expect(harness.fetches).toEqual([]);
    });

    it("sends nothing when the player leaves the play screen before the end", async () => {
      const harness = await ready();
      harness.app.dispatch("play");
      harness.app.dispatch("back");
      await settle(harness, 10000);
      expect(harness.fetches).toEqual([]);
    });
  });
});

describe("app MIDI controls", () => {
  const press = (input: ReturnType<typeof fakeInput>, note: number) => {
    input.emit([0x90, note, 90]);
    input.emit([0x80, note, 0]);
  };

  const started = async () => {
    const input = fakeInput();
    const harness = setup(fakeAccess([input], []));
    await harness.app.start();
    return { ...harness, input };
  };

  it("cycles to the next carol and wraps around", async () => {
    const { input, last, advance, toasts } = await started();
    const first = SONGS[0]?.id;
    for (let index = 0; index < SONGS.length; index += 1) {
      press(input, 38);
      advance(300);
    }
    expect(last().home?.songs.find((song) => song.selected)?.id).toBe(first);
    expect(toasts).toHaveLength(SONGS.length);
  });

  it("goes to the last carol from the first one", async () => {
    const { input, last, toasts } = await started();
    press(input, 36);
    const selected = last().home?.songs.find((song) => song.selected);
    expect(selected?.id).toBe(SONGS.at(-1)?.id);
    expect(toasts).toEqual([`MIDI: ${selected?.label ?? ""}`]);
  });

  it("starts play on E2 and shows the toast", async () => {
    const { input, last, toasts } = await started();
    press(input, 40);
    expect(last().screen).toBe("play");
    expect(toasts).toEqual(["MIDI: Graj"]);
  });

  it("keeps control keys out of the game", async () => {
    const { input, app, last, notes, advance, indexes } = await started();
    app.dispatch("play");
    const before = indexes.length;
    for (const note of [36, 38, 40, 93, 96]) press(input, note);
    advance(100);
    expect(notes).toEqual([]);
    expect(indexes).toHaveLength(before);
    expect(last().screen).toBe("play");
  });

  it("stops play after a 500 ms hold only", async () => {
    const { input, app, last, advance, toasts } = await started();
    app.dispatch("play");
    input.emit([0x90, 40, 90]);
    advance(300);
    input.emit([0x80, 40, 0]);
    advance(600);
    expect(last().screen).toBe("play");
    input.emit([0x90, 40, 90]);
    advance(550);
    expect(last().screen).toBe("home");
    expect(toasts).toEqual(["MIDI: Stop"]);
  });

  it("returns from the done screen with E2", async () => {
    const { input, app, last } = await started();
    app.dispatch("play");
    app.dispatch("finish");
    expect(last().screen).toBe("done");
    press(input, 40);
    expect(last().screen).toBe("home");
  });

  it("ignores song and play keys outside the home screen", async () => {
    const { input, app, last, toasts } = await started();
    app.dispatch("play");
    press(input, 38);
    press(input, 36);
    expect(last().screen).toBe("play");
    expect(toasts).toEqual([]);
  });

  it("ignores song keys while the probe is open", async () => {
    const output = fakeOutput();
    const input = fakeInput();
    const { app, last, toasts } = setup(fakeAccess([input], [output]));
    await app.start();
    app.dispatch("openProbe");
    press(input, 38);
    press(input, 40);
    expect(last().screen).toBe("probe");
    expect(toasts).toEqual([]);
  });

  it("leaves play and asks the host to toggle positioning", async () => {
    const { input, app, last, advance, hostCommands } = await started();
    app.dispatch("play");
    input.emit([0x90, 93, 90]);
    advance(550);
    expect(last().screen).toBe("home");
    expect(hostCommands).toEqual(["togglePositioning"]);
  });

  it("asks the host to toggle recording without leaving play", async () => {
    const { input, app, last, advance, hostCommands } = await started();
    app.dispatch("play");
    input.emit([0x90, 96, 90]);
    advance(550);
    expect(last().screen).toBe("play");
    expect(hostCommands).toEqual(["toggleRecording"]);
  });

  it("passes control keys to the game when the switch is off", async () => {
    const { input, app, notes } = await started();
    app.setMidiControls(false);
    press(input, 38);
    expect(notes.map((note) => note.note)).toEqual([38, 38]);
  });

  it("saves the MIDI controls switch and shows it", async () => {
    const { app, last, data } = await started();
    expect(last().home?.midi.toggle.checked).toBe(true);
    app.setMidiControls(false);
    expect(last().home?.midi.toggle.checked).toBe(false);
    expect(savedOptions(data)).toMatchObject({ midiControls: false });
    expect(last().home?.midi.legend).toHaveLength(5);
  });
});
