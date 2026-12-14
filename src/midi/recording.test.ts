import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  recordingFromNotes,
  validateRecording,
  type Recording,
} from "./recording";
import { cichaNoc } from "../songs/cicha-noc";
import { lulajzeJezuniu } from "../songs/lulajze-jezuniu";
import { przybiezeliDoBetlejem } from "../songs/przybiezeli-do-betlejem";
import { songRecording } from "../../test/support/song-recording";

const valid = (): Recording => ({
  name: "demo",
  events: [
    { t: 0, data: [0x90, 60, 90] },
    { t: 100, data: [0x80, 60, 0] },
  ],
});

function errorOf(value: unknown): string {
  const result = validateRecording(value);
  return result.ok ? "" : result.error;
}

describe("validateRecording", () => {
  it("accepts a good recording", () => {
    const result = validateRecording(valid());
    expect(result).toEqual({ ok: true, recording: valid() });
  });

  it("accepts an empty event list", () => {
    expect(validateRecording({ name: "x", events: [] }).ok).toBe(true);
  });

  it("accepts a short message and equal times", () => {
    const events = [
      { t: 5, data: [0xc0, 3] },
      { t: 5, data: [0xfe] },
    ];
    expect(validateRecording({ name: "x", events }).ok).toBe(true);
  });

  it.each([null, 5, "text", [], undefined])("rejects %j", (value) => {
    expect(errorOf(value)).toBe("recording must be an object");
  });

  it.each(["", 7, undefined])("rejects the name %j", (name) => {
    expect(errorOf({ name, events: [] })).toBe(
      "name must be a non-empty string",
    );
  });

  it("rejects missing events", () => {
    expect(errorOf({ name: "x" })).toBe("events must be an array");
  });

  it("rejects an event that is not an object", () => {
    expect(errorOf({ name: "x", events: [3] })).toBe(
      "event 0: must be an object",
    );
  });

  it.each([-1, "0", Number.NaN, Infinity])("rejects time %j", (t) => {
    const events = [{ t, data: [0x90, 60, 90] }];
    expect(errorOf({ name: "x", events })).toBe(
      "event 0: t must be a number of milliseconds, 0 or more",
    );
  });

  it("accepts a fractional time", () => {
    const events = [{ t: 0.5, data: [0x90, 60, 90] }];
    expect(validateRecording({ name: "x", events }).ok).toBe(true);
  });

  it("rejects times that go back", () => {
    const events = [
      { t: 10, data: [0x90, 60, 90] },
      { t: 9, data: [0x80, 60, 0] },
    ];
    expect(errorOf({ name: "x", events })).toBe(
      "event 1: t must not be smaller than the time before it",
    );
  });

  it.each([
    [[]],
    [[0x90, 60, 90, 1]],
    ["abc"],
    [[0x90, 60.5, 90]],
    [[0x90, 60, "90"]],
    [undefined],
  ])("rejects the data %j by length or type", (data) => {
    const events = [{ t: 0, data }];
    expect(errorOf({ name: "x", events })).toBe(
      "event 0: data must be 1 to 3 integers",
    );
  });

  it.each([[[0x40, 60, 90]], [[0x100, 60, 90]], [[-1, 60, 90]]])(
    "rejects the status byte in %j",
    (data) => {
      const events = [{ t: 0, data }];
      expect(errorOf({ name: "x", events })).toBe(
        "event 0: first byte must be a status byte (128 to 255)",
      );
    },
  );

  it.each([[[0x90, 128, 90]], [[0x90, 60, -1]]])(
    "rejects the data byte in %j",
    (data) => {
      const events = [{ t: 0, data }];
      expect(errorOf({ name: "x", events })).toBe(
        "event 0: data bytes must be 0 to 127",
      );
    },
  );

  it("names the first bad event", () => {
    const events = [
      { t: 0, data: [0x90, 60, 90] },
      { t: 1, data: [0x90, 60, 90] },
      { t: 2, data: [] },
    ];
    expect(errorOf({ name: "x", events })).toMatch(/^event 2: /);
  });
});

describe("recordingFromNotes", () => {
  it("builds a note on and a note off for each note", () => {
    const recording = recordingFromNotes("two", [
      { note: 60, start: 0, duration: 300 },
      { note: 62, start: 300, duration: 200, velocity: 50 },
    ]);
    expect(recording).toEqual({
      name: "two",
      events: [
        { t: 0, data: [0x90, 60, 90] },
        { t: 300, data: [0x80, 60, 0] },
        { t: 300, data: [0x90, 62, 50] },
        { t: 500, data: [0x80, 62, 0] },
      ],
    });
  });

  it("puts a note off before a note on at the same time", () => {
    const recording = recordingFromNotes("same", [
      { note: 62, start: 100, duration: 100 },
      { note: 60, start: 0, duration: 100 },
    ]);
    expect(recording.events.map((event) => event.data[0])).toEqual([
      0x90, 0x80, 0x90, 0x80,
    ]);
    expect(recording.events.map((event) => event.t)).toEqual([
      0, 100, 100, 200,
    ]);
  });

  it("uses the given channel", () => {
    const recording = recordingFromNotes(
      "ch",
      [{ note: 60, start: 0, duration: 10 }],
      3,
    );
    expect(recording.events.map((event) => event.data[0])).toEqual([
      0x92, 0x82,
    ]);
  });

  it("builds an empty recording from no notes", () => {
    expect(recordingFromNotes("none", [])).toEqual({
      name: "none",
      events: [],
    });
  });

  it("builds a valid recording", () => {
    const recording = recordingFromNotes("ok", [
      { note: 60, start: 0, duration: 10 },
    ]);
    expect(validateRecording(recording).ok).toBe(true);
  });

  it("rejects a channel outside 1 to 16", () => {
    const notes = [{ note: 60, start: 0, duration: 10 }];
    expect(() => recordingFromNotes("bad", notes, 17)).toThrow(RangeError);
    expect(() => recordingFromNotes("bad", notes, 0)).toThrow(RangeError);
  });
});

describe("fixtures", () => {
  const load = (file: string): unknown =>
    JSON.parse(readFileSync(`test/fixtures/midi/${file}.json`, "utf8"));

  it.each([
    "c-major-scale",
    "scale-c-major",
    "wrong-notes",
    "cicha-noc-correct",
    "lulajze-jezuniu-octave-lower",
    "przybiezeli-do-betlejem-correct",
  ])("%s is a valid recording", (file) => {
    const result = validateRecording(load(file));
    expect(result.ok).toBe(true);
  });

  it("cicha-noc-correct is made from the song data", () => {
    expect(load("cicha-noc-correct")).toEqual(
      songRecording("cicha-noc-correct", cichaNoc),
    );
  });

  it("lulajze-jezuniu-octave-lower is the song one octave lower", () => {
    expect(load("lulajze-jezuniu-octave-lower")).toEqual(
      songRecording("lulajze-jezuniu-octave-lower", lulajzeJezuniu, -12),
    );
  });

  it("przybiezeli-do-betlejem-correct is made from the song data", () => {
    expect(load("przybiezeli-do-betlejem-correct")).toEqual(
      songRecording("przybiezeli-do-betlejem-correct", przybiezeliDoBetlejem),
    );
  });

  it("scale-c-major is C4 to C5 with 300 ms per note", () => {
    const result = validateRecording(load("scale-c-major"));
    if (!result.ok) throw new Error(result.error);
    const events = result.recording.events;
    expect(events).toHaveLength(16);
    const ons = events.filter((event) => event.data[0] === 0x90);
    expect(ons.map((event) => event.data[1])).toEqual([
      60, 62, 64, 65, 67, 69, 71, 72,
    ]);
    expect(ons.map((event) => event.t)).toEqual([
      0, 300, 600, 900, 1200, 1500, 1800, 2100,
    ]);
  });

  it("wrong-notes has only black keys", () => {
    const result = validateRecording(load("wrong-notes"));
    if (!result.ok) throw new Error(result.error);
    const ons = result.recording.events.filter((e) => e.data[0] === 0x90);
    expect(ons.map((event) => event.data[1])).toEqual([61, 63, 66, 68, 70]);
  });
});
