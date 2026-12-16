import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  KEY_COLOURS,
  WHITE_KEYS_FROM_MIDDLE_C,
  colourOf,
  isBlackKey,
  isMiddleC,
  noteNameOf,
  solfegeOf,
  textColourOf,
} from "./colours";

// One row per pitch class, from C (0) to H (11).
const PITCH_CLASSES = [
  { pc: 0, name: "C", solfege: "do", colour: "#E53935", text: "white" },
  { pc: 1, name: "C#", solfege: null, colour: "#37474F", text: "white" },
  { pc: 2, name: "D", solfege: "re", colour: "#FB8C00", text: "white" },
  { pc: 3, name: "D#", solfege: null, colour: "#37474F", text: "white" },
  { pc: 4, name: "E", solfege: "mi", colour: "#FDD835", text: "black" },
  { pc: 5, name: "F", solfege: "fa", colour: "#43A047", text: "white" },
  { pc: 6, name: "F#", solfege: null, colour: "#37474F", text: "white" },
  { pc: 7, name: "G", solfege: "sol", colour: "#29B6F6", text: "black" },
  { pc: 8, name: "G#", solfege: null, colour: "#37474F", text: "white" },
  { pc: 9, name: "A", solfege: "la", colour: "#3949AB", text: "white" },
  { pc: 10, name: "A#", solfege: null, colour: "#37474F", text: "white" },
  { pc: 11, name: "H", solfege: "si", colour: "#8E24AA", text: "white" },
];

describe("note colours", () => {
  // Middle C (60) is octave 4. 72 is C5. 36 is C2.
  for (const octaveStart of [60, 72, 36]) {
    for (const row of PITCH_CLASSES) {
      const midi = octaveStart + row.pc;
      it(`midi ${String(midi)} is ${row.name}`, () => {
        expect(noteNameOf(midi)).toBe(row.name);
        expect(solfegeOf(midi)).toBe(row.solfege);
        expect(colourOf(midi)).toBe(row.colour);
        expect(textColourOf(midi)).toBe(row.text);
      });
    }
  }

  it("marks only MIDI note 60 as middle C", () => {
    expect(isMiddleC(60)).toBe(true);
    expect(isMiddleC(72)).toBe(false);
    expect(isMiddleC(48)).toBe(false);
    expect(isMiddleC(61)).toBe(false);
  });

  it("lists the seven white keys from middle C in solfege order", () => {
    expect(WHITE_KEYS_FROM_MIDDLE_C.map(solfegeOf)).toEqual([
      "do",
      "re",
      "mi",
      "fa",
      "sol",
      "la",
      "si",
    ]);
    expect(WHITE_KEYS_FROM_MIDDLE_C.map(noteNameOf)).toEqual([
      "C",
      "D",
      "E",
      "F",
      "G",
      "A",
      "H",
    ]);
  });
});

describe("isBlackKey", () => {
  it("is true for the five black pitch classes in any octave", () => {
    const blackClasses = [1, 3, 6, 8, 10];
    for (const base of [36, 60, 72]) {
      for (let pc = 0; pc < 12; pc += 1) {
        expect(isBlackKey(base + pc)).toBe(blackClasses.includes(pc));
      }
    }
  });
});

describe("key colours shared by both keyboards", () => {
  it("has the white key, black key and target colours", () => {
    expect(KEY_COLOURS).toEqual({
      white: "#fafafa",
      black: "#000000",
      target: "#ffd600",
    });
  });

  it("uses the same values in the CSS of the on-screen keyboard", () => {
    const css = readFileSync("index.html", "utf8").toLowerCase();
    const background = (selector: string, colour: string): RegExp =>
      new RegExp(`${selector} \\{[^}]*background: ${colour};`);
    expect(css).toMatch(background("#keyboard \\.white", KEY_COLOURS.white));
    expect(css).toMatch(background("#keyboard \\.black", KEY_COLOURS.black));
    expect(css).toContain(`outline: 4px solid ${KEY_COLOURS.target};`);
  });
});
