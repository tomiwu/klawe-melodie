import { describe, expect, it } from "vitest";
import {
  buildMonitorView,
  isMonitorShortcut,
  type MonitorModel,
} from "./monitor-panel";

const model = (over: Partial<MonitorModel> = {}): MonitorModel => ({
  entries: [],
  inputName: "GO:KEYS",
  outputName: "GO:KEYS",
  outChannel: 1,
  recording: false,
  hasRecording: false,
  ...over,
});

describe("buildMonitorView", () => {
  it("shows the ports and the output channel", () => {
    const view = buildMonitorView(model({ outChannel: 4 }));
    expect(view.title).toBe("Monitor MIDI");
    expect(view.ports).toBe("Wejście: GO:KEYS | Wyjście: GO:KEYS");
    expect(view.channel).toBe("Kanał wyjściowy: 4");
  });

  it("shows a dash for a missing port and a text for an unnamed port", () => {
    const view = buildMonitorView(model({ inputName: null, outputName: "" }));
    expect(view.ports).toBe("Wejście: brak | Wyjście: bez nazwy");
  });

  it("shows a text for an empty list", () => {
    expect(buildMonitorView(model()).lines).toEqual(["Brak wiadomości"]);
  });

  it("lists the newest message first with time and direction", () => {
    const entries = [
      { direction: "in" as const, t: 1234, text: "Note On ch1 C4 v90" },
      { direction: "out" as const, t: 2000, text: "Note Off ch1 C4 v0" },
    ];
    expect(buildMonitorView(model({ entries })).lines).toEqual([
      "2.00 OUT Note Off ch1 C4 v0",
      "1.23 IN Note On ch1 C4 v90",
    ]);
  });

  it("enables Nagrywaj when it does not record, Pobierz JSON after a take", () => {
    const idle = buildMonitorView(model());
    expect(idle.buttons).toEqual([
      { action: "record", label: "Nagrywaj", enabled: true },
      { action: "stop", label: "Stop", enabled: false },
      { action: "download", label: "Pobierz JSON", enabled: false },
    ]);
    const done = buildMonitorView(model({ hasRecording: true }));
    expect(done.buttons.map((b) => b.enabled)).toEqual([true, false, true]);
  });

  it("enables Stop while it records", () => {
    const view = buildMonitorView(
      model({ recording: true, hasRecording: true }),
    );
    expect(view.buttons.map((b) => b.enabled)).toEqual([false, true, true]);
    expect(view.status).toBe("Nagrywanie…");
  });

  it("has no status when it does not record", () => {
    expect(buildMonitorView(model()).status).toBeNull();
  });
});

describe("isMonitorShortcut", () => {
  const key = (over = {}) => ({
    code: "KeyM",
    ctrlKey: true,
    shiftKey: true,
    altKey: false,
    metaKey: false,
    ...over,
  });

  it("accepts Ctrl+Shift+M", () => {
    expect(isMonitorShortcut(key())).toBe(true);
  });

  it.each([
    { code: "KeyN" },
    { ctrlKey: false },
    { shiftKey: false },
    { altKey: true },
    { metaKey: true },
  ])("rejects %j", (over) => {
    expect(isMonitorShortcut(key(over))).toBe(false);
  });
});
