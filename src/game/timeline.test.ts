import { describe, expect, it } from "vitest";
import type { SongNote } from "../songs/types";
import {
  MAX_SPEED_PERCENT,
  MIN_SPEED_PERCENT,
  beatsToMs,
  msToBeats,
  visibleNotes,
} from "./timeline";

describe("beatsToMs", () => {
  it("converts at 100 % speed", () => {
    expect(beatsToMs(1, 120, 100)).toBe(500);
    expect(beatsToMs(4, 60, 100)).toBe(4000);
    expect(beatsToMs(0, 90, 100)).toBe(0);
  });

  it("converts at 60 % speed", () => {
    expect(beatsToMs(1, 120, 60)).toBeCloseTo(833.3333, 3);
    expect(beatsToMs(3, 100, 60)).toBe(3000);
  });

  it("clamps the speed to 25-100 %", () => {
    expect(beatsToMs(1, 60, 200)).toBe(1000);
    expect(beatsToMs(1, 60, 5)).toBe(4000);
    expect(MIN_SPEED_PERCENT).toBe(25);
    expect(MAX_SPEED_PERCENT).toBe(100);
  });
});

describe("msToBeats", () => {
  it("is the inverse of beatsToMs", () => {
    expect(msToBeats(beatsToMs(2.5, 96, 60), 96, 60)).toBeCloseTo(2.5, 10);
    expect(msToBeats(500, 120, 100)).toBe(1);
  });
});

describe("visibleNotes", () => {
  // At 60 bpm and 100 %, one beat is 1000 ms.
  const notes: readonly SongNote[] = [
    { pitch: 60, start: 0, length: 1 },
    { pitch: 62, start: 1, length: 1 },
    { pitch: 64, start: 2, length: 2 },
    { pitch: 65, start: 4, length: 1 },
  ];
  const query = (from: number, to: number) =>
    visibleNotes(notes, 60, 100, from, to).map((n) => n.pitch);

  it("returns the notes that overlap the window", () => {
    expect(query(1500, 2500)).toEqual([62, 64]);
  });

  it("returns a note that started before the window and still sounds", () => {
    expect(query(3000, 3500)).toEqual([64]);
  });

  it("excludes a note that ends exactly at the window start", () => {
    expect(query(1000, 1500)).toEqual([62]);
  });

  it("excludes a note that starts exactly at the window end", () => {
    expect(query(0, 1000)).toEqual([60]);
  });

  it("returns nothing for an empty window or a window after the song", () => {
    expect(query(500, 500)).toEqual([]);
    expect(query(6000, 7000)).toEqual([]);
  });

  it("uses the speed to scale the window", () => {
    // At 50 % one beat is 2000 ms: the note at beat 1 sounds from 2000 to 4000 ms.
    const at50 = visibleNotes(notes, 60, 50, 2500, 3000).map((n) => n.pitch);
    expect(at50).toEqual([62]);
  });
});
