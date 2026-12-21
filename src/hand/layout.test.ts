import { describe, expect, it } from "vitest";
import { POSITIONS } from "./positions";
import {
  BLACK_PITCHES,
  WHITE_PITCHES,
  fingerX,
  handX,
  keyX,
  whiteIndex,
} from "./layout";

describe("keyboard layout of the hand view", () => {
  it("has 15 white keys from C4 to C6 and 10 black keys", () => {
    expect(WHITE_PITCHES).toHaveLength(15);
    expect(WHITE_PITCHES[0]).toBe(60);
    expect(WHITE_PITCHES.at(-1)).toBe(84);
    expect(BLACK_PITCHES).toEqual([61, 63, 66, 68, 70, 73, 75, 78, 80, 82]);
  });

  it("numbers the white keys from the left", () => {
    expect(whiteIndex(60)).toBe(0);
    expect(whiteIndex(71)).toBe(6);
    expect(whiteIndex(72)).toBe(7);
    expect(whiteIndex(84)).toBe(14);
    expect(whiteIndex(61)).toBe(-1);
    expect(whiteIndex(40)).toBe(-1);
  });

  it("puts a white key in the middle of its slot", () => {
    expect(keyX(60)).toBe(0.5);
    expect(keyX(62)).toBe(1.5);
    expect(keyX(84)).toBe(14.5);
  });

  it("puts a black key on the edge between two white keys", () => {
    expect(keyX(61)).toBe(1);
    expect(keyX(63)).toBe(2);
    expect(keyX(66)).toBe(4);
    expect(keyX(82)).toBe(13);
  });

  it("has no place for a key outside C4 to C6", () => {
    expect(keyX(59)).toBeNull();
    expect(keyX(85)).toBeNull();
  });

  it("puts the hand so that the thumb is over the first key of the position", () => {
    for (const [index, position] of POSITIONS.entries()) {
      expect(handX(index)).toBe(keyX(position.keys[0] ?? 0));
    }
    expect(handX(2)).toBe(7.5);
    expect(handX(9)).toBe(0.5);
  });

  it("puts each finger over its key", () => {
    for (const [index, position] of POSITIONS.entries()) {
      for (const [at, pitch] of position.keys.entries()) {
        expect(handX(index) + fingerX(at + 1)).toBeCloseTo(keyX(pitch) ?? NaN);
      }
    }
  });
});
