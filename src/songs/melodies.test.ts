import { describe, expect, it } from "vitest";
import { SONGS } from "./index";
import type { Song } from "./types";

function find(id: string): Song {
  const song = SONGS.find((s) => s.id === id);
  if (song === undefined) throw new Error("missing song " + id);
  return song;
}

describe("song melodies", () => {
  it("plays Wśród nocnej ciszy as in the supplied score", () => {
    const pitches = find("wsrod-nocnej-ciszy").notes.map((n) => n.pitch);
    const phrase = [72, 74, 71, 72, 67, 76, 76, 77, 74, 76];
    const refrain = [
      72, 76, 72, 76, 77, 74, 71, 67, 72, 76, 72, 76, 77, 74, 71, 67, 72, 72,
      74, 74, 76, 72, 72, 74, 74, 72,
    ];
    expect(pitches).toEqual([...phrase, ...phrase, ...refrain, ...refrain]);
  });

  it("keeps the lengths of Wśród nocnej ciszy in the first refrain line", () => {
    const notes = find("wsrod-nocnej-ciszy").notes;
    const lengths = notes.slice(20, 28).map((n) => n.length);
    expect(lengths).toEqual([1, 1, 1, 1, 1.5, 0.5, 1, 1]);
  });

  it.each([
    ["wsrod-nocnej-ciszy", 24],
    ["cicha-noc", 12],
    ["lulajze-jezuniu", 16],
  ] as const)("song %s has %i bars", (id, bars) => {
    const song = find(id);
    const last = song.notes[song.notes.length - 1];
    if (last === undefined) throw new Error("no notes");
    expect(Math.ceil((last.start + last.length) / song.beatsPerBar)).toBe(bars);
  });
});
