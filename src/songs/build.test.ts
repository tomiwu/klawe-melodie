import { describe, expect, it } from "vitest";
import { REST, buildNotes } from "./build";

describe("buildNotes", () => {
  it("puts the notes one after the other", () => {
    expect(
      buildNotes([
        [60, 1],
        [62, 1.5],
        [64, 0.5],
      ]),
    ).toEqual([
      { pitch: 60, start: 0, length: 1 },
      { pitch: 62, start: 1, length: 1.5 },
      { pitch: 64, start: 2.5, length: 0.5 },
    ]);
  });

  it("skips a rest but keeps its time", () => {
    expect(
      buildNotes([
        [60, 1],
        [REST, 2],
        [67, 1],
      ]),
    ).toEqual([
      { pitch: 60, start: 0, length: 1 },
      { pitch: 67, start: 3, length: 1 },
    ]);
  });

  it("returns no notes for no steps", () => {
    expect(buildNotes([])).toEqual([]);
  });
});
