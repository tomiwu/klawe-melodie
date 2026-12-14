import { describe, expect, it } from "vitest";
import { fakeOutput } from "../../test/support/fake-midi";
import {
  DEFAULT_VELOCITY,
  allNotesOff,
  allNotesOffBytes,
  noteOff,
  noteOffBytes,
  noteOn,
  noteOnBytes,
  programChange,
  programChangeBytes,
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

describe("output bytes", () => {
  it("gives the same bytes as the sink functions", () => {
    expect(noteOnBytes(5, 60)).toEqual([0x94, 60, DEFAULT_VELOCITY]);
    expect(noteOffBytes(5, 60)).toEqual([0x84, 60, 0]);
    expect(programChangeBytes(5, 73)).toEqual([0xc4, 73]);
    expect(allNotesOffBytes(5)).toEqual([0xb4, 123, 0]);
  });

  it("rejects a channel that is out of range", () => {
    expect(() => noteOnBytes(0, 60)).toThrow(RangeError);
    expect(() => allNotesOffBytes(17)).toThrow(RangeError);
  });
});
