import { describe, expect, it } from "vitest";
import type { HandCue } from "../hand/guide";
import { expectedOf } from "./expected";

const cue: HandCue = {
  index: 0,
  pitch: 67,
  position: 4,
  finger: 3,
  hand: null,
  thumb: 63,
};

describe("expectedOf", () => {
  it("takes the finger and the hand of the cue", () => {
    expect(expectedOf(cue)).toEqual({ hand: null, finger: 3 });
    expect(expectedOf({ ...cue, hand: "L" })).toEqual({ hand: "L", finger: 3 });
  });

  it("gives nothing for no cue or a key without a finger", () => {
    expect(expectedOf(null)).toBeNull();
    expect(expectedOf({ ...cue, finger: null })).toBeNull();
  });
});
