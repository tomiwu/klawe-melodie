import { describe, expect, it } from "vitest";
import type { Song } from "./types";
import { validateSong } from "./validate";

function song(overrides: Partial<Song> = {}): Song {
  return {
    id: "test-song",
    title: "Test",
    bpm: 100,
    beatsPerBar: 4,
    notes: [
      { pitch: 60, start: 0, length: 1 },
      { pitch: 62, start: 1, length: 1 },
    ],
    ...overrides,
  };
}

describe("validateSong", () => {
  it("accepts a correct song", () => {
    expect(validateSong(song())).toEqual([]);
  });

  it("accepts notes that touch and notes at the range limits", () => {
    const notes = [
      { pitch: 60, start: 0, length: 0.5 },
      { pitch: 84, start: 0.5, length: 0.5 },
    ];
    expect(validateSong(song({ notes }))).toEqual([]);
  });

  it("reports a note below the range", () => {
    const notes = [{ pitch: 59, start: 0, length: 1 }];
    expect(validateSong(song({ notes }))).toEqual([
      "note 0: pitch 59 is outside 60-84",
    ]);
  });

  it("reports a note above the range", () => {
    const notes = [{ pitch: 85, start: 0, length: 1 }];
    expect(validateSong(song({ notes }))).toEqual([
      "note 0: pitch 85 is outside 60-84",
    ]);
  });

  it("reports a length that is zero or negative", () => {
    const notes = [
      { pitch: 60, start: 0, length: 0 },
      { pitch: 60, start: 1, length: -1 },
    ];
    expect(validateSong(song({ notes }))).toEqual([
      "note 0: length 0 is not above 0",
      "note 1: length -1 is not above 0",
    ]);
  });

  it("reports notes that are not sorted by start", () => {
    const notes = [
      { pitch: 60, start: 2, length: 0.5 },
      { pitch: 62, start: 1, length: 0.5 },
    ];
    expect(validateSong(song({ notes }))).toEqual([
      "note 1: start 1 is before the previous start 2",
    ]);
  });

  it("reports overlapping notes", () => {
    const notes = [
      { pitch: 60, start: 0, length: 2 },
      { pitch: 62, start: 1, length: 1 },
    ];
    expect(validateSong(song({ notes }))).toEqual([
      "note 1: start 1 overlaps the previous note that ends at 2",
    ]);
  });

  it("reports a bpm outside 40-200", () => {
    expect(validateSong(song({ bpm: 39 }))).toEqual([
      "bpm 39 is outside 40-200",
    ]);
    expect(validateSong(song({ bpm: 201 }))).toEqual([
      "bpm 201 is outside 40-200",
    ]);
  });

  it("reports a bad id", () => {
    expect(validateSong(song({ id: "Cicha Noc" }))).toEqual([
      'id "Cicha Noc" is not kebab-case ASCII',
    ]);
  });

  it("reports a bad beatsPerBar", () => {
    expect(validateSong(song({ beatsPerBar: 0 }))).toEqual([
      "beatsPerBar 0 is not a positive integer",
    ]);
  });

  it("reports a song with no notes", () => {
    expect(validateSong(song({ notes: [] }))).toEqual([
      "the song has no notes",
    ]);
  });
});

describe("validateSong fingering override", () => {
  const full = [
    { hand: "R", finger: 1 },
    { hand: "L", finger: 5 },
  ] as const;

  it("accepts a song without an override and a correct override", () => {
    expect(validateSong(song({ fingering: full }))).toEqual([]);
  });

  it("rejects an override with a wrong number of entries", () => {
    expect(validateSong(song({ fingering: [full[0]] }))).toEqual([
      "fingering has 1 entries but the song has 2 notes",
    ]);
  });

  it("rejects a hand that is not L or R", () => {
    const fingering = [
      { hand: "X", finger: 1 },
      full[1],
    ] as unknown as Song["fingering"];
    expect(validateSong(song({ fingering }))).toEqual([
      'fingering 0: hand "X" is not L or R',
    ]);
  });

  it.each([0, 6, 2.5, Number.NaN])("rejects the finger %s", (finger) => {
    const fingering = [full[0], { hand: "R", finger }] as const;
    expect(validateSong(song({ fingering }))).toEqual([
      `fingering 1: finger ${String(finger)} is not a whole number from 1 to 5`,
    ]);
  });
});
