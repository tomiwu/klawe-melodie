import { describe, expect, it } from "vitest";
import { fakeOutput } from "../../test/support/fake-midi";
import {
  DEFAULT_VELOCITY,
  allNotesOff,
  noteOff,
  noteOn,
  programChange,
} from "./output";

const CHANNELS = Array.from({ length: 16 }, (_, index) => index + 1);

describe("output encoding", () => {
  it.each(CHANNELS)("encodes Note On on channel %i", (channel) => {
    const out = fakeOutput();
    noteOn(out, channel, 60, 90);
    expect(out.sent).toEqual([[0x90 + channel - 1, 60, 90]]);
  });

  it.each(CHANNELS)("encodes Note Off on channel %i", (channel) => {
    const out = fakeOutput();
    noteOff(out, channel, 60);
    expect(out.sent).toEqual([[0x80 + channel - 1, 60, 0]]);
  });

  it.each(CHANNELS)("encodes Program Change on channel %i", (channel) => {
    const out = fakeOutput();
    programChange(out, channel, 8);
    expect(out.sent).toEqual([[0xc0 + channel - 1, 8]]);
  });

  it.each(CHANNELS)("encodes All Notes Off on channel %i", (channel) => {
    const out = fakeOutput();
    allNotesOff(out, channel);
    expect(out.sent).toEqual([[0xb0 + channel - 1, 123, 0]]);
  });

  it("uses velocity 90 by default", () => {
    const out = fakeOutput();
    noteOn(out, 1, 60);
    expect(DEFAULT_VELOCITY).toBe(90);
    expect(out.sent).toEqual([[0x90, 60, 90]]);
  });

  it("masks data bytes to 7 bits", () => {
    const out = fakeOutput();
    noteOn(out, 1, 200, 300);
    expect(out.sent).toEqual([[0x90, 200 & 0x7f, 300 & 0x7f]]);
  });

  it.each([0, 17, 1.5, Number.NaN])("rejects channel %s", (channel) => {
    expect(() => {
      noteOn(fakeOutput(), channel, 60);
    }).toThrow(RangeError);
  });
});
