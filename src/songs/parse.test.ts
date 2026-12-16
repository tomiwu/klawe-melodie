import { describe, expect, it } from "vitest";
import { songFromJson } from "./parse";

const valid = () => ({
  id: "cicha-noc",
  title: "Cicha noc",
  bpm: 80,
  beatsPerBar: 3,
  steps: [
    [67, 1.5],
    [69, 0.5],
    [-1, 1],
    [64, 3],
  ],
});

function errorsOf(value: unknown): string[] {
  const result = songFromJson(value);
  return result.ok ? [] : result.errors;
}

describe("songFromJson", () => {
  it("builds a song from steps, with the same rule as buildNotes", () => {
    expect(songFromJson(valid())).toEqual({
      ok: true,
      song: {
        id: "cicha-noc",
        title: "Cicha noc",
        bpm: 80,
        beatsPerBar: 3,
        notes: [
          { pitch: 67, start: 0, length: 1.5 },
          { pitch: 69, start: 1.5, length: 0.5 },
          { pitch: 64, start: 3, length: 3 },
        ],
      },
    });
  });

  it.each([null, 5, "text", [], true])("rejects %j as a song", (value) => {
    expect(errorsOf(value)).toEqual(["the song is not an object"]);
  });

  it.each(["id", "title", "bpm", "beatsPerBar", "steps"])(
    "reports the missing field %s",
    (field) => {
      const song = Object.fromEntries(
        Object.entries(valid()).filter(([key]) => key !== field),
      );
      expect(errorsOf(song)).toHaveLength(1);
      expect(errorsOf(song)[0]).toContain(field);
    },
  );

  it.each([
    ["id", 5],
    ["title", null],
    ["bpm", "80"],
    ["beatsPerBar", true],
    ["steps", "none"],
  ])("reports a wrong type of %s", (field, value) => {
    expect(errorsOf({ ...valid(), [field]: value })).toEqual([
      expect.stringContaining(field),
    ]);
  });

  it("reports an empty title", () => {
    expect(errorsOf({ ...valid(), title: "  " })).toEqual(["title is empty"]);
  });

  it.each([[[67]], [[67, 1, 2]], [["67", 1]], [[67, "1"]], [67], [null]])(
    "reports the bad step %j",
    (step) => {
      expect(errorsOf({ ...valid(), steps: [[60, 1], step] })).toEqual([
        expect.stringContaining("step 1"),
      ]);
    },
  );

  it("reports every bad step", () => {
    expect(errorsOf({ ...valid(), steps: [[1], [60, 1], "x"] })).toHaveLength(
      2,
    );
  });

  it("reports the errors of validateSong", () => {
    expect(errorsOf({ ...valid(), bpm: 10 })).toEqual([
      "bpm 10 is outside 40-200",
    ]);
    expect(errorsOf({ ...valid(), steps: [[30, 1]] })).toEqual([
      "note 0: pitch 30 is outside 60-84",
    ]);
    expect(errorsOf({ ...valid(), steps: [[-1, 2]] })).toEqual([
      "the song has no notes",
    ]);
    expect(errorsOf({ ...valid(), steps: [[60, 0]] })).toEqual([
      "note 0: length 0 is not above 0",
    ]);
  });
});
