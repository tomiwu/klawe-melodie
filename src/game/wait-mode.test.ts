import { describe, expect, it } from "vitest";
import { songById } from "../../test/support/songs";
import type { Song } from "../songs/types";
import {
  LEAD_IN_BEATS,
  advance,
  currentNote,
  isDone,
  isWaiting,
  press,
  songSeconds,
  startWait,
  toFallingNotes,
} from "./wait-mode";

const cichaNoc = songById("cicha-noc");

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

// Run the clock long enough for the next note to reach the hit line.
function toHitLine(state: ReturnType<typeof startWait>) {
  return advance(state, 60_000, 100);
}

describe("startWait", () => {
  it("starts before the first note, on the first note", () => {
    const state = startWait(song);
    expect(state.index).toBe(0);
    expect(state.beat).toBe(-LEAD_IN_BEATS);
    expect(currentNote(state)?.pitch).toBe(60);
    expect(isWaiting(state)).toBe(false);
  });

  it("is done at once for a song with no notes", () => {
    const state = startWait({ ...song, notes: [] });
    expect(isDone(state)).toBe(true);
    expect(currentNote(state)).toBeNull();
  });
});

describe("advance", () => {
  it("runs the song time at the speed of the slider", () => {
    const full = advance(startWait(song), 500, 100);
    const half = advance(startWait(song), 500, 50);
    expect(full.beat).toBeCloseTo(-LEAD_IN_BEATS + 1);
    expect(half.beat).toBeCloseTo(-LEAD_IN_BEATS + 0.5);
  });

  it("takes twice as long at 50 % as at 100 %", () => {
    const wait = 500 * LEAD_IN_BEATS;
    expect(isWaiting(advance(startWait(song), wait, 100))).toBe(true);
    expect(isWaiting(advance(startWait(song), wait, 50))).toBe(false);
    expect(isWaiting(advance(startWait(song), wait * 2, 50))).toBe(true);
  });

  it("stops at the hit line of the current note", () => {
    const state = toHitLine(startWait(song));
    expect(state.beat).toBe(0);
    expect(isWaiting(state)).toBe(true);
    expect(advance(state, 5000, 100)).toEqual(state);
  });

  it("does not move after the last note", () => {
    const done = press(toHitLine(startWait({ ...song, notes: [] })), 60);
    expect(advance(done.state, 1000, 100)).toBe(done.state);
  });
});

describe("press", () => {
  it("accepts the exact pitch at the hit line and time runs again", () => {
    const waiting = toHitLine(startWait(song));
    const result = press(waiting, 60);
    expect(result.outcome).toBe("accepted");
    expect(result.state.index).toBe(1);
    const later = advance(result.state, 500, 100);
    expect(later.beat).toBeCloseTo(1);
    expect(isWaiting(later)).toBe(false);
  });

  it("rejects another pitch and does not advance", () => {
    const waiting = toHitLine(startWait(song));
    const result = press(waiting, 62);
    expect(result.outcome).toBe("wrong");
    expect(result.state).toBe(waiting);
  });

  it("rejects the same note in another octave", () => {
    const waiting = toHitLine(startWait(song));
    expect(press(waiting, 72).outcome).toBe("wrong");
    expect(press(waiting, 48).outcome).toBe("wrong");
  });

  it("accepts another octave with the colour rule", () => {
    const waiting = toHitLine(startWait(song));
    expect(press(waiting, 72, "colour").outcome).toBe("accepted");
    expect(press(waiting, 48, "colour").state.index).toBe(1);
    expect(press(waiting, 62, "colour").outcome).toBe("wrong");
  });

  it("accepts the exact pitch a little before the hit line", () => {
    const early = advance(startWait(song), 1000, 100);
    expect(isWaiting(early)).toBe(false);
    expect(press(early, 60).outcome).toBe("accepted");
  });

  it("returns done after the last note", () => {
    const first = press(toHitLine(startWait(song)), 60);
    const second = press(toHitLine(first.state), 62);
    expect(second.outcome).toBe("done");
    expect(isDone(second.state)).toBe(true);
    expect(currentNote(second.state)).toBeNull();
  });

  it("keeps returning done when the song is over", () => {
    const first = press(toHitLine(startWait(song)), 60);
    const second = press(toHitLine(first.state), 62);
    expect(press(second.state, 60).outcome).toBe("done");
  });
});

describe("falling notes", () => {
  it("converts beats to seconds at 100 % speed", () => {
    expect(songSeconds(song, 2)).toBe(1);
    expect(toFallingNotes(song)).toEqual([
      { pitch: 60, startSec: 0, durationSec: 0.5 },
      { pitch: 62, startSec: 1, durationSec: 0.5 },
    ]);
  });

  it("gives one falling note for each note of Cicha noc", () => {
    expect(toFallingNotes(cichaNoc)).toHaveLength(cichaNoc.notes.length);
  });
});

describe("a whole song", () => {
  it("plays through Cicha noc with the exact notes", () => {
    let state = startWait(cichaNoc);
    let outcome = "";
    for (const note of cichaNoc.notes) {
      const result = press(toHitLine(state), note.pitch);
      state = result.state;
      outcome = result.outcome;
    }
    expect(outcome).toBe("done");
  });
});
