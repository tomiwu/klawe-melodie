import { describe, expect, it } from "vitest";
import type { NoteEvent } from "../input/bus";
import type { Song } from "../songs/types";
import type { MatchRule } from "./match";
import { createWaitSession, MAX_FRAME_MS } from "./session";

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

describe("pad feedback", () => {
  it("pulses no pad while the block falls", () => {
    const { session } = setup();
    expect(session.frame(0).pads.pulse).toEqual([]);
  });

  it("pulses the pad of the waiting note until the key is played", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    expect(session.frame(now).pads.pulse).toEqual([60]);
    session.onNote(on(60), now);
    expect(session.frame(now + 50).pads.pulse).toEqual([]);
  });

  it("pulses the pads of all keys with the colour in the colour mode", () => {
    const { session, run } = setup(100, true, "colour");
    session.frame(0);
    const now = run(0, 2000);
    expect(session.frame(now).pads.pulse).toEqual([60, 72, 84]);
  });

  it("pulses the pad also with hints off", () => {
    const { session, run } = setup(100, false);
    session.frame(0);
    const now = run(0, 2000);
    expect(session.frame(now).pads.pulse).toEqual([60]);
  });

  it("flashes the pad of the right key", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(60), now);
    expect(session.frame(now + 50).pads.cues).toEqual([
      { pitch: 60, kind: "hit", startMs: now },
    ]);
  });

  it("flashes the pad of a wrong key red", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(61), now);
    expect(session.frame(now + 50).pads.cues).toEqual([
      { pitch: 61, kind: "wrong", startMs: now },
    ]);
  });

  it("flashes the pad of the key that was pressed, not of the target", () => {
    const { session, run } = setup(100, true, "colour");
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(48), now);
    expect(session.frame(now).pads.cues[0]?.pitch).toBe(48);
  });

  it("drops a cue after its flash is over", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(on(61), now);
    expect(session.frame(now + 500).pads.cues).toEqual([]);
  });

  it("does not flash at the start of a note in a waiting mode", () => {
    expect(setup().session.frame(0).pads.flashOnStart).toBe(false);
  });

  it("gives no cue for Note Off", () => {
    const { session, run } = setup();
    session.frame(0);
    const now = run(0, 2000);
    session.onNote(off(60), now);
    expect(session.frame(now).pads.cues).toEqual([]);
  });

  it("gives no cue for a key after the last note", () => {
    const { session, run } = setup();
    session.frame(0);
    let now = run(0, 2000);
    session.onNote(on(60), now);
    now = run(now, 4000);
    session.onNote(on(62), now);
    session.onNote(on(65), now + 10);
    expect(session.frame(now + 20).pads.cues).toEqual([
      { pitch: 62, kind: "hit", startMs: now },
    ]);
  });
});

describe("hand cue (issue 34)", () => {
  function handSession(handView: boolean | undefined) {
    return createWaitSession(
      song,
      { speed: 100, hints: true, rule: "exact", handView },
      () => undefined,
    );
  }

  it("gives no cue and no badge when the hand view is off", () => {
    for (const flag of [undefined, false]) {
      const session = handSession(flag);
      expect(session.hand()).toBeNull();
      expect(session.frame(0).finger).toBeNull();
    }
  });

  it("gives the position and the finger of the current note", () => {
    const session = handSession(true);
    expect(session.hand()).toEqual({
      index: 0,
      pitch: 60,
      position: 0,
      finger: 1,
      hand: null,
      thumb: 60,
    });
    expect(session.frame(0).finger).toEqual({ index: 0, number: 1 });
  });

  it("keeps the expected finger after a wrong key and moves on after a right key", () => {
    const session = handSession(true);
    session.onNote(on(65), 0);
    expect(session.hand()?.finger).toBe(1);
    expect(session.frame(0).finger).toEqual({ index: 0, number: 1 });
    session.onNote(on(60), 10);
    expect(session.hand()).toMatchObject({ index: 1, pitch: 62, finger: 2 });
    session.onNote(on(62), 20);
    expect(session.hand()).toBeNull();
    expect(session.frame(30).finger).toBeNull();
  });
});

describe("wrong presses (issue 59)", () => {
  it("starts at zero", () => {
    expect(setup().session.wrong()).toBe(0);
  });

  it("counts each wrong press and not the right ones", () => {
    const { session } = setup();
    session.onNote(on(61), 100);
    session.onNote(on(62), 200);
    session.onNote(on(60), 300);
    session.onNote(on(60), 400);
    expect(session.wrong()).toBe(3);
  });

  it("counts a wrong key of the colour rule and not a key of the same colour", () => {
    const { session } = setup(100, true, "colour");
    session.onNote(on(72), 100);
    session.onNote(on(61), 200);
    expect(session.wrong()).toBe(1);
  });

  it("ignores note off events", () => {
    const { session } = setup();
    session.onNote(off(61), 100);
    expect(session.wrong()).toBe(0);
  });

  it("does not count presses after the song is over", () => {
    const { session, done } = setup();
    session.onNote(on(60), 100);
    session.onNote(on(62), 200);
    expect(done()).toBe(1);
    session.onNote(on(61), 300);
    expect(session.wrong()).toBe(0);
  });
});
