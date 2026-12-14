import { describe, expect, it } from "vitest";
import type { NoteEvent } from "../input/bus";
import type { Song } from "../songs/types";
import type { MatchRule } from "./match";
import { createWaitSession, MAX_FRAME_MS } from "./session";

// 120 bpm: one beat is 500 ms at 100 % speed.
const song: Song = {
  id: "test",
  title: "Test",
  bpm: 120,
  beatsPerBar: 4,
  notes: [
    { pitch: 60, start: 0, length: 1 },
    { pitch: 62, start: 2, length: 1 },
  ],
};

const on = (note: number): NoteEvent => ({
  type: "noteOn",
  note,
  velocity: 90,
});
const off = (note: number): NoteEvent => ({
  type: "noteOff",
  note,
  velocity: 0,
});

function setup(speed = 100, hints = true, rule: MatchRule = "exact") {
  let done = 0;
  const session = createWaitSession(
    song,
    { speed, hints, rule },
    () => (done += 1),
  );
  // Run the frames of 50 ms until the time has passed.
  const run = (fromMs: number, toMs: number): number => {
    let now = fromMs;
    while (now < toMs) {
      now += 50;
      session.frame(now);
    }
    return now;
  };
  return { session, run, done: () => done };
}

describe("frame", () => {
  it("shows the notes in seconds and starts before the first note", () => {
    const { session } = setup();
    const scene = session.frame(0);
    expect(scene.notes).toHaveLength(2);
    expect(scene.songSec).toBe(-1.5);
    expect(scene.shake).toBeNull();
  });

  it("runs the song time with the speed", () => {
    const full = setup(100);
    full.session.frame(0);
    const half = setup(50);
    half.session.frame(0);
    expect(full.session.frame(100).songSec).toBeCloseTo(-1.4);
    expect(half.session.frame(100).songSec).toBeCloseTo(-1.45);
  });

  it("stops at the hit line while the key is not played", () => {
    const { session, run } = setup();
    session.frame(0);
    run(0, 10_000);
    expect(session.frame(10_100).songSec).toBe(0);
    expect(session.targets()).toEqual([60]);
  });

  it("limits one step, so a paused tab does not jump", () => {
    const { session } = setup();
    session.frame(0);
    const scene = session.frame(60_000);
    expect(scene.songSec).toBeCloseTo(-1.5 + MAX_FRAME_MS / 1000);
  });

  it("passes the hints option on to the scene", () => {
    expect(setup(100, false).session.frame(0).hints).toBe(false);
    expect(setup(100, true).session.frame(0).hints).toBe(true);
  });
});

describe("notes", () => {
  it("accepts the exact pitch and moves to the next note", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(60), now);
    expect(session.index()).toBe(1);
    expect(session.targets()).toEqual([62]);
  });

  it("shakes the current block for a wrong key and does not advance", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(61), now);
    expect(session.index()).toBe(0);
    expect(session.frame(now).shake).toEqual({ index: 0, startMs: now });
  });

  it("keeps the shake after 200 ms; the renderer ends it", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(61), now);
    expect(session.frame(now + 500).shake).toEqual({ index: 0, startMs: now });
  });

  it("ignores Note Off", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(off(60), now);
    session.onNote(off(61), now);
    expect(session.index()).toBe(0);
    expect(session.frame(now).shake).toBeNull();
  });

  it("calls onDone once after the last note", () => {
    const { session, run, done } = setup();
    session.frame(0);
    let now = run(0, 2000);
    session.onNote(on(60), now);
    now = run(now, now + 3000);
    session.onNote(on(62), now);
    expect(done()).toBe(1);
    expect(session.targets()).toEqual([]);
    session.onNote(on(62), now);
    expect(done()).toBe(1);
  });
});

describe("colour rule", () => {
  it("accepts the same colour in another octave", () => {
    const { session, run } = setup(100, true, "colour");
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(48), now);
    expect(session.index()).toBe(1);
  });

  it("shakes for another colour", () => {
    const { session, run } = setup(100, true, "colour");
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(62), now);
    expect(session.index()).toBe(0);
    expect(session.frame(now).shake).toEqual({ index: 0, startMs: now });
  });

  it("targets every key of the colour and asks for large blocks", () => {
    const { session } = setup(100, true, "colour");
    expect(session.targets()).toEqual([60, 72, 84]);
    expect(session.frame(0).large).toBe(true);
  });

  it("asks for normal blocks with the exact rule", () => {
    expect(setup().session.frame(0).large).toBe(false);
  });
});
