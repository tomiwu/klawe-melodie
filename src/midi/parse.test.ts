import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fakeAccess, fakeInput } from "../../test/support/fake-midi";
import { parseMessage } from "./parse";

const CHANNELS = Array.from({ length: 16 }, (_, index) => index + 1);

describe("parseMessage", () => {
  it.each(CHANNELS)("parses Note On on channel %i", (channel) => {
    expect(parseMessage([0x90 + channel - 1, 60, 100])).toEqual({
      kind: "noteOn",
      channel,
      note: 60,
      velocity: 100,
    });
  });

  it.each(CHANNELS)("parses Note Off on channel %i", (channel) => {
    expect(parseMessage([0x80 + channel - 1, 61, 20])).toEqual({
      kind: "noteOff",
      channel,
      note: 61,
      velocity: 20,
    });
  });

  it.each(CHANNELS)(
    "treats Note On velocity 0 on channel %i as Note Off",
    (channel) => {
      expect(parseMessage([0x90 + channel - 1, 62, 0]).kind).toBe("noteOff");
    },
  );

  it("reports other channel messages with their channel", () => {
    expect(parseMessage([0xb2, 64, 127])).toEqual({
      kind: "other",
      channel: 3,
      note: 64,
      velocity: 127,
    });
  });

  it("reports system messages with channel 0", () => {
    expect(parseMessage([0xf8])).toEqual({
      kind: "other",
      channel: 0,
      note: 0,
      velocity: 0,
    });
  });

  it("reports a short note message as other", () => {
    expect(parseMessage([0x90, 60]).kind).toBe("other");
  });

  it("reports an empty message as other with channel 0", () => {
    expect(parseMessage([])).toEqual({
      kind: "other",
      channel: 0,
      note: 0,
      velocity: 0,
    });
  });

  it("accepts a Uint8Array", () => {
    expect(parseMessage(Uint8Array.from([0x91, 72, 50])).channel).toBe(2);
  });
});

interface Recording {
  name: string;
  events: { t: number; data: number[] }[];
}

describe("recorded sequence c-major-scale", () => {
  it("replays through a fake input and parses to the expected notes", () => {
    const recording = JSON.parse(
      readFileSync("test/fixtures/midi/c-major-scale.json", "utf8"),
    ) as Recording;
    const input = fakeInput();
    fakeAccess([input], []);
    const kinds: string[] = [];
    const notes: string[] = [];
    input.onmidimessage = (event) => {
      const message = parseMessage(event.data ?? []);
      kinds.push(`${message.kind}@${String(message.channel)}`);
      if (message.kind === "noteOn") notes.push(String(message.note));
    };
    for (const event of recording.events) input.emit(event.data);
    expect(recording.name).toBe("c-major-scale");
    expect(kinds).toEqual([
      "noteOn@1",
      "noteOff@1",
      "noteOn@1",
      "noteOff@1",
      "noteOn@10",
      "other@1",
      "noteOn@2",
      "noteOff@2",
    ]);
    expect(notes).toEqual(["60", "62", "36", "64"]);
  });
});
