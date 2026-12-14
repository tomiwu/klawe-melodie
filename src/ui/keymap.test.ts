import { describe, expect, it } from "vitest";
import { isBlackKey } from "../notes/colours";
import { noteForCode } from "./keymap";

describe("computer key map (PRD D20)", () => {
  it.each([
    ["KeyA", 60],
    ["KeyS", 62],
    ["KeyD", 64],
    ["KeyF", 65],
    ["KeyG", 67],
    ["KeyH", 69],
    ["KeyJ", 71],
    ["KeyK", 72],
  ])("maps %s to the white key %i", (code, note) => {
    expect(noteForCode(code)).toBe(note);
    expect(isBlackKey(note)).toBe(false);
  });

  it.each([
    ["KeyW", 61],
    ["KeyE", 63],
    ["KeyT", 66],
    ["KeyY", 68],
    ["KeyU", 70],
  ])("maps %s to the black key %i", (code, note) => {
    expect(noteForCode(code)).toBe(note);
    expect(isBlackKey(note)).toBe(true);
  });

  it.each(["KeyQ", "Space", "Digit1", "", "constructor", "toString"])(
    "ignores %j",
    (code) => {
      expect(noteForCode(code)).toBeUndefined();
    },
  );
});
