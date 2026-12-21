import { describe, expect, it } from "vitest";
import { SONGS } from "../../test/support/songs";
import { isBlackKey } from "../notes/colours";
import { keyLabelForNote, noteForCode } from "./keymap";

const WHITE_KEYS: [string, number][] = [
  ["KeyZ", 60],
  ["KeyX", 62],
  ["KeyC", 64],
  ["KeyV", 65],
  ["KeyB", 67],
  ["KeyN", 69],
  ["KeyM", 71],
  ["KeyQ", 72],
  ["KeyW", 74],
  ["KeyE", 76],
  ["KeyR", 77],
  ["KeyT", 79],
  ["KeyY", 81],
  ["KeyU", 83],
  ["KeyI", 84],
];

const BLACK_KEYS: [string, number][] = [
  ["KeyS", 61],
  ["KeyD", 63],
  ["KeyG", 66],
  ["KeyH", 68],
  ["KeyJ", 70],
  ["Digit2", 73],
  ["Digit3", 75],
  ["Digit5", 78],
  ["Digit6", 80],
  ["Digit7", 82],
];

describe("computer key map", () => {
  it.each(WHITE_KEYS)("maps %s to the white key %i", (code, note) => {
    expect(noteForCode(code)).toBe(note);
    expect(isBlackKey(note)).toBe(false);
  });

  it.each(BLACK_KEYS)("maps %s to the black key %i", (code, note) => {
    expect(noteForCode(code)).toBe(note);
    expect(isBlackKey(note)).toBe(true);
  });

  it("maps every note from 60 to 84 to exactly one code", () => {
    const codes = [...WHITE_KEYS, ...BLACK_KEYS];
    expect(codes).toHaveLength(25);
    expect(new Set(codes.map(([, note]) => note))).toEqual(
      new Set(Array.from({ length: 25 }, (_, index) => 60 + index)),
    );
    expect(new Set(codes.map(([code]) => code)).size).toBe(25);
  });

  it.each(["KeyA", "KeyK", "KeyF", "Space", "Digit1", "", "constructor"])(
    "ignores %j",
    (code) => {
      expect(noteForCode(code)).toBeUndefined();
    },
  );

  it("maps every note of every song to a computer key", () => {
    const notes = new Set(
      SONGS.flatMap((song) => song.notes.map((note) => note.pitch)),
    );
    expect(notes.size).toBeGreaterThan(0);
    for (const note of notes) {
      expect(keyLabelForNote(note), `note ${String(note)}`).toBeDefined();
    }
  });
});

describe("keyLabelForNote", () => {
  it.each([
    [60, "Z"],
    [61, "S"],
    [71, "M"],
    [72, "Q"],
    [73, "2"],
    [82, "7"],
    [84, "I"],
  ])("labels note %i as %s", (note, label) => {
    expect(keyLabelForNote(note)).toBe(label);
  });

  it.each([59, 85, 0, -1, 60.5])("has no label for %j", (note) => {
    expect(keyLabelForNote(note)).toBeUndefined();
  });
});
