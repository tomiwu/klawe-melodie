import { describe, expect, it } from "vitest";
import {
  fakeAccess,
  fakeInput,
  fakeOutput,
  type FakeAccess,
} from "../test/support/fake-midi";
import { readFileSync } from "node:fs";
import { createApp } from "./app";
import { createBus, type NoteEvent } from "./input/bus";
import { validateRecording } from "./midi/recording";
import {
  DEFAULT_OPTIONS,
  OPTIONS_KEY,
  OUT_CHANNEL_KEY,
  SHOW_KEYBOARD_KEY,
  type StorageLike,
} from "./settings";
import { SONGS } from "./songs";
import type { MonitorView } from "./ui/monitor-panel";
import type { View } from "./ui/views";

function setup(
  access: FakeAccess | null | "reject" = fakeAccess([], []),
  stored: Record<string, string> = {},
  debug = false,
) {
  let time = 0;
  const views: View[] = [];
  const panels: (MonitorView | null)[] = [];
  const downloads: { filename: string; text: string }[] = [];
  const counts: number[] = [];
  const data: Record<string, string> = { ...stored };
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
  const app = createApp({
    requestMidi,
    storage,
    songs: SONGS,
    clock: { now: () => time },
    bus,
    render: (view) => views.push(view),
    onMidiIn: (count) => counts.push(count),
    debug,
    renderMonitor: (view) => panels.push(view),
    download: (filename, text) => downloads.push({ filename, text }),
  });
  return {
    app,
    views,
    panels,
    downloads,
    panel: () => panels.at(-1) ?? null,
    at: (ms: number) => {
      time = ms;
    },
    counts,
    notes,
    data,
    last: () => views.at(-1) as View,
    advance: (ms: number) => {
      for (let spent = 0; spent < ms; spent += 50) {
        time += 50;
        app.tick();
      }
    },
  };
}

const connected = () => {
  const output = fakeOutput();
  const access = fakeAccess([fakeInput()], [output]);
  return { access, output };
};

describe("app start", () => {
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
    });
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
