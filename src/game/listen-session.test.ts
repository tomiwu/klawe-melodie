import { describe, expect, it } from "vitest";
import type { Song } from "../songs/types";
import { createListenSession } from "./listen-session";
import { MAX_FRAME_MS } from "./session";

// 120 bpm: one beat is 500 ms at 100 % speed. The first note is at 1500 ms.
const song: Song = {
  id: "test",
  title: "Test",
  bpm: 120,
  beatsPerBar: 4,
  notes: [
    { pitch: 60, start: 0, length: 1 },
    { pitch: 62, start: 1, length: 1 },
    { pitch: 64, start: 2, length: 1 },
  ],
};

interface Sent {
  data: readonly number[];
  timestamp: number | undefined;
}

function setup(speed = 100, channel = 1, program = 0) {
  const sent: Sent[] = [];
  let done = 0;
  const session = createListenSession(
    song,
    { speed, channel, program },
    () => ({ send: (data, timestamp) => sent.push({ data, timestamp }) }),
    () => (done += 1),
  );
  // Frames of 50 ms from `fromMs` up to `toMs`.
  const run = (fromMs: number, toMs: number): void => {
    for (let now = fromMs; now <= toMs; now += 50) session.frame(now);
  };
  return { session, sent, run, done: () => done };
}

const bytes = (sent: Sent[]) => sent.map((item) => [...item.data]);

describe("sending", () => {
  it("sends Program Change first, with the timestamp of the first frame", () => {
    const { session, sent } = setup(100, 5, 8);
    session.frame(1000);
    expect(sent).toEqual([{ data: [0xc4, 8], timestamp: 1000 }]);
  });

  it("sends the first Note On 100 ms ahead, with its exact timestamp", () => {
    const { session, sent, run } = setup();
    session.frame(1000);
    run(1050, 2450);
    // The window reaches song time 1500 ms when the song time is 1450 ms.
    const first = sent.find((item) => item.data[0] === 0x90);
    expect(first?.timestamp).toBe(2500);
    expect(bytes(sent).slice(0, 2)).toEqual([
      [0xc0, 0],
      [0x90, 60, 90],
    ]);
  });

  it("sends every note once, in order, as On/Off pairs", () => {
    const { session, sent, run } = setup();
    session.frame(0);
    run(50, 4000);
    expect(bytes(sent)).toEqual([
      [0xc0, 0],
      [0x90, 60, 90],
      [0x80, 60, 0],
      [0x90, 62, 90],
      [0x80, 62, 0],
      [0x90, 64, 90],
      [0x80, 64, 0],
    ]);
  });

  it("sends the notes on the output channel", () => {
    const { session, sent, run } = setup(100, 10);
    session.frame(0);
    run(50, 4000);
    expect(sent.map((item) => item.data[0])).toEqual([
      0xc9, 0x99, 0x89, 0x99, 0x89, 0x99, 0x89,
    ]);
  });

  it("runs at half the pace at 50 % speed", () => {
    const { session, sent, run } = setup(50);
    session.frame(0);
    run(50, 2800);
    expect(bytes(sent)).toEqual([[0xc0, 0]]);
    run(2850, 3000);
    expect(bytes(sent)[1]).toEqual([0x90, 60, 90]);
  });

  it("sends nothing again for the same frame time", () => {
    const { session, sent } = setup();
    session.frame(0);
    session.frame(0);
    expect(sent).toHaveLength(1);
  });
});

describe("frame", () => {
  it("starts 3 beats before the first note", () => {
    const { session } = setup();
    const scene = session.frame(0);
    expect(scene.songSec).toBe(-1.5);
    expect(scene.notes).toHaveLength(3);
    expect(scene.shake).toBeNull();
  });

  it("reaches the first note at the hit line after the lead-in", () => {
    const { session } = setup();
    session.frame(0);
    for (let now = 50; now < 1500; now += 50) session.frame(now);
    expect(session.frame(1500).songSec).toBeCloseTo(0);
  });

  it("does not jump after a pause of the frames", () => {
    const { session } = setup();
    session.frame(0);
    const scene = session.frame(60_000);
    expect(scene.songSec).toBeCloseTo(-1.5 + MAX_FRAME_MS / 1000);
  });

  it("takes the time from tick as well as from frame", () => {
    const { session } = setup();
    session.tick(0);
    session.tick(50);
    expect(session.frame(100).songSec).toBeCloseTo(-1.4);
  });
});

describe("end of the song", () => {
  it("calls done once, after the last Note Off", () => {
    const { session, run, done } = setup();
    session.frame(0);
    run(50, 2900);
    expect(done()).toBe(0);
    run(2950, 5000);
    expect(done()).toBe(1);
  });

  it("sends nothing more after the end", () => {
    const { session, sent, run } = setup();
    session.frame(0);
    run(50, 5000);
    const count = sent.length;
    run(5050, 9000);
    expect(sent).toHaveLength(count);
  });
});

describe("stop", () => {
  it("sends Note Off for the sounding note, then All Notes Off", () => {
    const { session, sent, run } = setup(100, 2);
    session.frame(0);
    // The first note started at 1500 ms and has not ended.
    run(50, 1650);
    const before = sent.length;
    session.stop();
    expect(bytes(sent.slice(before))).toEqual([
      [0x81, 60, 0],
      [0xb1, 123, 0],
    ]);
  });

  it("puts the stop messages after the messages that are scheduled ahead", () => {
    const { session, sent, run } = setup();
    session.frame(0);
    run(50, 1450);
    const lastTimestamp = Math.max(...sent.map((item) => item.timestamp ?? 0));
    session.stop();
    const stops = sent.slice(-2);
    expect(stops.map((item) => item.timestamp)).toEqual([
      lastTimestamp,
      lastTimestamp,
    ]);
  });

  it("sends only All Notes Off when nothing sounds", () => {
    const { session, sent } = setup();
    session.frame(0);
    session.stop();
    expect(bytes(sent).slice(1)).toEqual([[0xb0, 123, 0]]);
  });

  it("sends the stop messages once and sends nothing after", () => {
    const { session, sent, run } = setup();
    session.frame(0);
    session.stop();
    const count = sent.length;
    session.stop();
    run(50, 5000);
    expect(sent).toHaveLength(count);
  });

  it("sends All Notes Off at a stop after the end of the song", () => {
    const { session, sent, run } = setup();
    session.frame(0);
    run(50, 5000);
    session.stop();
    expect(bytes(sent).slice(-1)).toEqual([[0xb0, 123, 0]]);
  });

  it("does not call done after a stop", () => {
    const { session, run, done } = setup();
    session.frame(0);
    session.stop();
    run(50, 5000);
    expect(done()).toBe(0);
  });
});

describe("other parts of the game interface", () => {
  it("ignores keys, has no target and counts the started notes", () => {
    const { session, run } = setup();
    session.onNote({ type: "noteOn", note: 60, velocity: 90 }, 0);
    expect(session.targets()).toEqual([]);
    expect(session.index()).toBe(0);
    session.frame(0);
    run(50, 1450);
    expect(session.index()).toBe(1);
    run(1500, 4000);
    expect(session.index()).toBe(3);
  });
});

describe("pad feedback", () => {
  it("flashes the pad when its note starts, by the song clock", () => {
    const { session } = setup();
    expect(session.frame(0).pads).toEqual({
      pulse: [],
      cues: [],
      flashOnStart: true,
    });
  });
});

describe("hand cue (issue 34)", () => {
  function handSetup(handView: boolean) {
    const session = createListenSession(
      song,
      { speed: 100, channel: 1, program: 0, handView },
      () => ({ send: () => undefined }),
      () => undefined,
    );
    const run = (fromMs: number, toMs: number): void => {
      for (let now = fromMs; now <= toMs; now += 50) session.frame(now);
    };
    return { session, run };
  }

  it("gives no cue when the hand view is off", () => {
    const { session, run } = handSetup(false);
    run(0, 2000);
    expect(session.hand()).toBeNull();
    expect(session.frame(2050).finger).toBeNull();
  });

  it("shows the first note before it sounds, then the sounding note", () => {
    const { session, run } = handSetup(true);
    expect(session.hand()).toMatchObject({ index: 0, finger: 1 });
    session.frame(0);
    run(50, 1450);
    expect(session.hand()).toMatchObject({ index: 0, finger: 1 });
    run(1500, 2000);
    expect(session.hand()).toMatchObject({ index: 1, pitch: 62, finger: 2 });
    expect(session.frame(2050).finger).toEqual({ index: 1, number: 2 });
    run(2100, 2600);
    expect(session.hand()).toMatchObject({ index: 2, finger: 3 });
  });
});
