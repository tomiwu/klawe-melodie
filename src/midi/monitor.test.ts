import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createMonitor, describeMessage, MONITOR_SIZE } from "./monitor";
import { validateRecording } from "./recording";

describe("describeMessage", () => {
  it.each([
    [[0x90, 60, 90], "Note On ch1 C4 v90"],
    [[0x80, 60, 0], "Note Off ch1 C4 v0"],
    [[0x90, 60, 0], "Note Off ch1 C4 v0"],
    [[0x99, 36, 100], "Note On ch10 C2 v100"],
    [[0x91, 71, 80], "Note On ch2 H4 v80"],
    [[0x90, 61, 64], "Note On ch1 C#4 v64"],
    [[0x90, 0, 1], "Note On ch1 C-1 v1"],
    [[0xb0, 64, 127], "Control Change ch1 cc64 v127"],
    [[0xc2, 5], "Program Change ch3 p5"],
    [[0xe0, 0, 64], "Pitch Bend ch1 8192"],
    [[0xf8], "System F8"],
    [[0xa0, 60, 10], "Other A0 3C 0A"],
    [[0x90, 60], "Other 90 3C"],
    [[], "Empty message"],
  ])("describes %j", (data, text) => {
    expect(describeMessage(data)).toBe(text);
  });
});

describe("createMonitor ring buffer", () => {
  it("starts empty", () => {
    expect(createMonitor().entries()).toEqual([]);
  });

  it("keeps direction, time and text", () => {
    const monitor = createMonitor();
    monitor.add("in", 10, [0x90, 60, 90]);
    monitor.add("out", 20, [0x80, 60, 0]);
    expect(monitor.entries()).toEqual([
      { direction: "in", t: 10, text: "Note On ch1 C4 v90" },
      { direction: "out", t: 20, text: "Note Off ch1 C4 v0" },
    ]);
  });

  it("keeps only the last 50 messages", () => {
    const monitor = createMonitor();
    for (let n = 0; n < MONITOR_SIZE + 5; n += 1) monitor.add("in", n, [0xfa]);
    const entries = monitor.entries();
    expect(MONITOR_SIZE).toBe(50);
    expect(entries).toHaveLength(50);
    expect(entries[0]?.t).toBe(5);
    expect(entries.at(-1)?.t).toBe(54);
  });

  it("copies the bytes", () => {
    const monitor = createMonitor();
    const data = [0x90, 60, 90];
    monitor.add("in", 0, data);
    data[1] = 61;
    expect(monitor.entries()[0]?.text).toBe("Note On ch1 C4 v90");
  });
});

describe("createMonitor recording", () => {
  it("has no recording at first", () => {
    const monitor = createMonitor();
    expect(monitor.isRecording()).toBe(false);
    expect(monitor.exportRecording("x")).toBeNull();
  });

  it("records only the input, with times from the start", () => {
    const monitor = createMonitor();
    monitor.add("in", 5, [0x90, 1, 1]);
    monitor.startRecording(100);
    monitor.add("in", 100, [0x90, 60, 90]);
    monitor.add("out", 150, [0x90, 62, 90]);
    monitor.add("in", 400.5, [0x80, 60, 0]);
    monitor.stopRecording();
    monitor.add("in", 500, [0x90, 64, 90]);
    expect(monitor.isRecording()).toBe(false);
    expect(monitor.exportRecording("take")).toEqual({
      name: "take",
      events: [
        { t: 0, data: [0x90, 60, 90] },
        { t: 300.5, data: [0x80, 60, 0] },
      ],
    });
  });

  it("records clock packets without removing notes from the list", () => {
    const monitor = createMonitor();
    monitor.add("in", 0, [0x90, 60, 90]);
    monitor.startRecording(0);
    for (let n = 1; n <= MONITOR_SIZE; n++) monitor.add("in", n, [0xf8]);
    expect(monitor.isRecording()).toBe(true);
    expect(monitor.exportRecording("x")?.events).toHaveLength(MONITOR_SIZE);
    expect(monitor.entries()).toEqual([
      { direction: "in", t: 0, text: "Note On ch1 C4 v90" },
    ]);
  });

  it("a new recording replaces the old one", () => {
    const monitor = createMonitor();
    monitor.startRecording(0);
    monitor.add("in", 1, [0xf8]);
    monitor.stopRecording();
    monitor.startRecording(10);
    expect(monitor.exportRecording("x")?.events).toEqual([]);
  });

  it("an empty recording passes the validator", () => {
    const monitor = createMonitor();
    monitor.startRecording(0);
    expect(validateRecording(monitor.exportRecording("x")).ok).toBe(true);
  });

  it("exports the replayed scale fixture as a valid recording", () => {
    const text = readFileSync("test/fixtures/midi/scale-c-major.json", "utf8");
    const source = validateRecording(JSON.parse(text));
    if (!source.ok) throw new Error(source.error);
    const monitor = createMonitor();
    monitor.startRecording(1000);
    for (const event of source.recording.events) {
      monitor.add("in", 1000 + event.t, event.data);
    }
    const exported = monitor.exportRecording("scale");
    expect(validateRecording(exported).ok).toBe(true);
    expect(exported?.events).toEqual(source.recording.events);
  });
});
