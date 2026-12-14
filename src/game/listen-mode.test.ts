import { describe, expect, it } from "vitest";
import type { Song } from "../songs/types";
import {
  LOOKAHEAD_MS,
  buildSchedule,
  endMs,
  songBeatAt,
  soundingNotes,
  startsNote,
  stopMessages,
  takeDue,
} from "./listen-mode";

// 120 bpm: one beat is 500 ms at 100 % speed. The song time starts
// 3 beats before the first note (the lead-in of the falling blocks).
const song: Song = {
  id: "test",
  title: "Test",
  bpm: 120,
  beatsPerBar: 4,
  notes: [
    { pitch: 60, start: 0, length: 1 },
    { pitch: 62, start: 1, length: 1 },
    { pitch: 64, start: 2, length: 1 },
  ],
};

const options = (speed: number, channel = 1, program = 0) => ({
  speed,
  channel,
  program,
});

describe("buildSchedule", () => {
  it("sends Program Change first, then Note On and Note Off in order", () => {
    const schedule = buildSchedule(song, options(100));
    expect(schedule).toEqual([
      { atMs: 0, data: [0xc0, 0] },
      { atMs: 1500, data: [0x90, 60, 90] },
      { atMs: 2000, data: [0x80, 60, 0] },
      { atMs: 2000, data: [0x90, 62, 90] },
      { atMs: 2500, data: [0x80, 62, 0] },
      { atMs: 2500, data: [0x90, 64, 90] },
      { atMs: 3000, data: [0x80, 64, 0] },
    ]);
  });

  it("stretches the times at 50 % speed", () => {
    const times = buildSchedule(song, options(50)).map((item) => item.atMs);
    expect(times).toEqual([0, 3000, 4000, 4000, 5000, 5000, 6000]);
  });

  it("encodes the output channel in every status byte", () => {
    const schedule = buildSchedule(song, options(100, 10, 8));
    expect(schedule.map((item) => item.data[0])).toEqual([
      0xc9, 0x99, 0x89, 0x99, 0x89, 0x99, 0x89,
    ]);
    expect(schedule[0]?.data).toEqual([0xc9, 8]);
  });

  it("sends the chosen program", () => {
    expect(buildSchedule(song, options(100, 1, 73))[0]?.data).toEqual([
      0xc0, 73,
    ]);
  });

  it("sends only the Program Change for a song with no notes", () => {
    const empty = { ...song, notes: [] };
    expect(buildSchedule(empty, options(100))).toEqual([
      { atMs: 0, data: [0xc0, 0] },
    ]);
  });
});

describe("endMs", () => {
  it("is the time of the last message", () => {
    expect(endMs(buildSchedule(song, options(100)))).toBe(3000);
    expect(endMs([])).toBe(0);
  });
});

describe("songBeatAt", () => {
  it("starts 3 beats before the first note", () => {
    expect(songBeatAt(song, 100, 0)).toBe(-3);
  });

  it("reaches the first note at the hit line after the lead-in", () => {
    expect(songBeatAt(song, 100, 1500)).toBe(0);
    expect(songBeatAt(song, 50, 3000)).toBe(0);
  });
});

describe("takeDue", () => {
  const schedule = buildSchedule(song, options(100));

  it("takes the messages before the end of the window", () => {
    const first = takeDue(schedule, 0, 1500);
    expect(first.due).toEqual([{ atMs: 0, data: [0xc0, 0] }]);
    expect(first.cursor).toBe(1);
    const second = takeDue(schedule, first.cursor, 2001);
    expect(second.due.map((item) => item.data)).toEqual([
      [0x90, 60, 90],
      [0x80, 60, 0],
      [0x90, 62, 90],
    ]);
    expect(second.cursor).toBe(4);
  });

  it("takes nothing when no message is due", () => {
    expect(takeDue(schedule, 1, 100)).toEqual({ due: [], cursor: 1 });
  });

  it("takes the rest at the end of the song", () => {
    const rest = takeDue(schedule, 5, 10_000);
    expect(rest.due).toHaveLength(2);
    expect(rest.cursor).toBe(schedule.length);
    expect(takeDue(schedule, rest.cursor, 20_000).due).toEqual([]);
  });

  it("uses a lookahead of 100 ms", () => {
    expect(LOOKAHEAD_MS).toBe(100);
  });
});

describe("stop", () => {
  const schedule = buildSchedule(song, options(100, 3));

  it("lists the notes that sound after the sent messages", () => {
    expect(soundingNotes(schedule, 0)).toEqual([]);
    expect(soundingNotes(schedule, 2)).toEqual([60]);
    expect(soundingNotes(schedule, 3)).toEqual([]);
    expect(soundingNotes(schedule, 4)).toEqual([62]);
  });

  it("sends Note Off for every sounding note, then All Notes Off", () => {
    expect(stopMessages(schedule, 2, 3)).toEqual([
      [0x82, 60, 0],
      [0xb2, 123, 0],
    ]);
  });

  it("sends only All Notes Off when no note sounds", () => {
    expect(stopMessages(schedule, 0, 3)).toEqual([[0xb2, 123, 0]]);
    expect(stopMessages(schedule, schedule.length, 3)).toEqual([
      [0xb2, 123, 0],
    ]);
  });
});

describe("startsNote", () => {
  it("is true for Note On only", () => {
    expect(startsNote({ atMs: 0, data: [0x90, 60, 90] })).toBe(true);
    expect(startsNote({ atMs: 0, data: [0x80, 60, 0] })).toBe(false);
    expect(startsNote({ atMs: 0, data: [0xc0, 0] })).toBe(false);
  });
});
