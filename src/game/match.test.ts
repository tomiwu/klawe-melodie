import { describe, expect, it } from "vitest";
import { matches, targetPitches } from "./match";

describe("matches: exact", () => {
  it("accepts only the same pitch", () => {
    expect(matches("exact", 60, 60)).toBe(true);
    expect(matches("exact", 60, 72)).toBe(false);
    expect(matches("exact", 60, 62)).toBe(false);
  });
});

describe("matches: colour", () => {
  it("accepts the same pitch class in any octave", () => {
    expect(matches("colour", 60, 60)).toBe(true);
    expect(matches("colour", 60, 48)).toBe(true);
    expect(matches("colour", 60, 72)).toBe(true);
    expect(matches("colour", 60, 84)).toBe(true);
  });

  it("rejects another pitch class", () => {
    expect(matches("colour", 60, 62)).toBe(false);
    expect(matches("colour", 60, 71)).toBe(false);
  });

  it("rejects a black key for a white-key target", () => {
    expect(matches("colour", 60, 61)).toBe(false);
  });

  it("accepts any black key for a black-key target", () => {
    for (const pitch of [61, 63, 66, 68, 70, 73, 82]) {
      expect(matches("colour", 61, pitch)).toBe(true);
      expect(matches("colour", 70, pitch)).toBe(true);
    }
  });

  it("rejects a white key for a black-key target", () => {
    expect(matches("colour", 61, 60)).toBe(false);
    expect(matches("colour", 61, 73 + 1)).toBe(false);
  });
});

describe("targetPitches", () => {
  it("gives only the target for the exact rule", () => {
    expect(targetPitches("exact", 64)).toEqual([64]);
  });

  it("gives every key of the same pitch class on the keyboard", () => {
    expect(targetPitches("colour", 60)).toEqual([60, 72, 84]);
    expect(targetPitches("colour", 67)).toEqual([67, 79]);
  });

  it("gives every black key on the keyboard for a black-key target", () => {
    expect(targetPitches("colour", 61)).toEqual([
      61, 63, 66, 68, 70, 73, 75, 78, 80, 82,
    ]);
  });

  it("finds the keys for a target outside the keyboard", () => {
    expect(targetPitches("colour", 48)).toEqual([60, 72, 84]);
  });
});
