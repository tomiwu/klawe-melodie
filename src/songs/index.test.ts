import { describe, expect, it } from "vitest";
import { SONGS, validateSongList } from "./index";
import type { Song } from "./types";

describe("song list", () => {
  it("lists all six songs in menu order", () => {
    expect(SONGS.map((s) => s.id)).toEqual([
      "wsrod-nocnej-ciszy",
      "cicha-noc",
      "lulajze-jezuniu",
      "dzisiaj-w-betlejem",
      "przybiezeli-do-betlejem",
      "gdy-sliczna-panna",
    ]);
  });

  it("has no validation errors in any song", () => {
    expect(validateSongList(SONGS)).toEqual([]);
  });

  it.each(SONGS.map((s) => [s.id, s] as const))(
    "song %s has no errors alone",
    (_id, song) => {
      expect(validateSongList([song])).toEqual([]);
    },
  );

  it("reports a duplicate song id", () => {
    const first = SONGS[0] as Song;
    expect(validateSongList([first, first])).toEqual([
      `duplicate song id "${first.id}"`,
    ]);
  });

  it("prefixes song errors with the song id", () => {
    const bad: Song = { ...(SONGS[0] as Song), bpm: 10 };
    expect(validateSongList([bad])).toEqual([
      `${bad.id}: bpm 10 is outside 40-200`,
    ]);
  });
});
