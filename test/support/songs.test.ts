import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SONGS, songById } from "./songs";

describe("songs from the public folder", () => {
  it("lists the six songs in menu order", () => {
    expect(SONGS.map((s) => s.id)).toEqual([
      "wsrod-nocnej-ciszy",
      "cicha-noc",
      "lulajze-jezuniu",
      "dzisiaj-w-betlejem",
      "przybiezeli-do-betlejem",
      "gdy-sliczna-panna",
    ]);
  });

  it("finds a song by id and throws for an unknown id", () => {
    expect(songById("cicha-noc").title).toBe("Cicha noc");
    expect(() => songById("nope")).toThrow("nope");
  });

  it("keeps the notes of the TypeScript songs from before issue 33", () => {
    const before: unknown = JSON.parse(
      readFileSync(
        new URL("../fixtures/songs-before-33.json", import.meta.url),
        "utf8",
      ),
    );
    expect(SONGS).toEqual(before);
  });
});
