import { describe, expect, it } from "vitest";
import type { Song } from "../songs/types";
import { blockFinger, createHandGuide } from "./guide";

const song: Song = {
  id: "t",
  title: "T",
  bpm: 80,
  beatsPerBar: 4,
  notes: [
    { pitch: 67, start: 0, length: 1 },
    { pitch: 64, start: 1, length: 1 },
    { pitch: 69, start: 2, length: 1 },
  ],
};

describe("hand guide", () => {
  it("gives the cue of each note of the song", () => {
    const guide = createHandGuide(song);
    expect(guide.cue(0)).toEqual({
      index: 0,
      pitch: 67,
      position: 4,
      finger: 3,
      hand: null,
      thumb: 64,
    });
    expect(guide.cue(1)).toEqual({
      index: 1,
      pitch: 64,
      position: 4,
      finger: 1,
      hand: null,
      thumb: 64,
    });
    expect(guide.cue(2)).toEqual({
      index: 2,
      pitch: 69,
      position: 4,
      finger: 4,
      hand: null,
      thumb: 64,
    });
  });

  it("gives no cue after the last note or before the first", () => {
    const guide = createHandGuide(song);
    expect(guide.cue(3)).toBeNull();
    expect(guide.cue(-1)).toBeNull();
  });
});

describe("finger of a block", () => {
  it("gives the block index and the finger number", () => {
    const cue = createHandGuide(song).cue(1);
    expect(blockFinger(cue)).toEqual({ index: 1, number: 1 });
  });

  it("gives nothing without a cue or without a finger", () => {
    expect(blockFinger(null)).toBeNull();
    expect(
      blockFinger({
        index: 0,
        pitch: 66,
        position: 0,
        finger: null,
        hand: null,
        thumb: 60,
      }),
    ).toBeNull();
  });
});
