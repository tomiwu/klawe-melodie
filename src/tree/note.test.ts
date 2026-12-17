import { describe, expect, it } from "vitest";
import { colourOf } from "../notes/colours";
import { colourHex, heightOf, noteCommand, strengthOf } from "./note";

const RANGE = { low: 60, high: 72 };

describe("heightOf", () => {
  it("maps the lowest note to 0 and the highest to 1", () => {
    expect(heightOf(60, RANGE)).toBe(0);
    expect(heightOf(72, RANGE)).toBe(1);
  });

  it("maps the pitches in between linearly", () => {
    expect(heightOf(66, RANGE)).toBe(0.5);
    expect(heightOf(61, RANGE)).toBe(0.083);
    expect(heightOf(71, RANGE)).toBe(0.917);
  });

  it("clamps a pitch outside the range", () => {
    expect(heightOf(40, RANGE)).toBe(0);
    expect(heightOf(100, RANGE)).toBe(1);
  });

  it("uses 0.5 when all notes have one pitch", () => {
    expect(heightOf(64, { low: 64, high: 64 })).toBe(0.5);
    expect(heightOf(30, { low: 64, high: 64 })).toBe(0.5);
  });
});

describe("colourHex", () => {
  it("gives the block colour in lower case without #", () => {
    expect(colourHex(60)).toBe("e53935");
    expect(colourHex(64)).toBe("fdd835");
    expect(colourHex(61)).toBe("37474f");
  });

  it("matches colourOf for every pitch", () => {
    for (let pitch = 36; pitch <= 96; pitch += 1) {
      expect(`#${colourHex(pitch)}`).toBe(colourOf(pitch).toLowerCase());
    }
  });
});

describe("strengthOf", () => {
  it("divides the velocity by 127", () => {
    expect(strengthOf(127)).toBe(1);
    expect(strengthOf(90)).toBe(0.71);
    expect(strengthOf(64)).toBe(0.5);
  });

  it("is at least 0.4", () => {
    expect(strengthOf(10)).toBe(0.4);
    expect(strengthOf(0)).toBe(0.4);
    expect(strengthOf(51)).toBe(0.4);
  });

  it("is at most 1", () => {
    expect(strengthOf(200)).toBe(1);
  });
});

describe("noteCommand", () => {
  it("writes the note command of the tree", () => {
    expect(noteCommand(66, 90, RANGE)).toBe("note 0.5 37474f 600 0.71");
    expect(noteCommand(60, 127, RANGE)).toBe("note 0 e53935 600 1");
    expect(noteCommand(64, 20, RANGE)).toBe("note 0.333 fdd835 600 0.4");
  });
});
