import { describe, expect, it } from "vitest";
import {
  FLASH_MS,
  NO_FEEDBACK,
  PULSE_PERIOD_MS,
  flashLevel,
  padEffects,
  pruneCues,
  pulseLevel,
  type PadFeedback,
} from "./pads";
import type { FallingNote } from "./layout";

const notes: FallingNote[] = [
  { pitch: 60, startSec: 1, durationSec: 1 },
  { pitch: 62, startSec: 3, durationSec: 1 },
];

describe("flashLevel", () => {
  it("is 1 at the start and falls to 0 after FLASH_MS", () => {
    expect(flashLevel(0)).toBe(1);
    expect(flashLevel(FLASH_MS / 2)).toBeCloseTo(0.5);
    expect(flashLevel(FLASH_MS)).toBe(0);
  });

  it("is 0 before the start and long after it", () => {
    expect(flashLevel(-1)).toBe(0);
    expect(flashLevel(5 * FLASH_MS)).toBe(0);
  });
});

describe("pulseLevel", () => {
  it("swings between 0 and 1 with the period", () => {
    expect(pulseLevel(0)).toBeCloseTo(0.5);
    expect(pulseLevel(PULSE_PERIOD_MS / 4)).toBeCloseTo(1);
    expect(pulseLevel((3 * PULSE_PERIOD_MS) / 4)).toBeCloseTo(0);
  });
});

describe("pruneCues", () => {
  it("drops the cues that are over", () => {
    const cues = [
      { pitch: 60, kind: "hit", startMs: 0 },
      { pitch: 62, kind: "wrong", startMs: 900 },
    ] as const;
    expect(pruneCues(cues, 1000)).toEqual([cues[1]]);
  });
});

describe("padEffects", () => {
  it("has no effect with no note under the hit line and no feedback", () => {
    expect(padEffects(notes, 0, NO_FEEDBACK, 0).size).toBe(0);
  });

  it("glows the pad of a note while the note is played", () => {
    const effects = padEffects(notes, 1.5, NO_FEEDBACK, 0);
    expect(effects.get(60)?.glow).toBe(true);
    expect(effects.get(62)).toBeUndefined();
  });

  it("stops the glow after the end of the note", () => {
    expect(padEffects(notes, 2, NO_FEEDBACK, 0).get(60)).toBeUndefined();
  });

  it("flashes at the start of a note when the song clock flashes pads", () => {
    const feedback: PadFeedback = { ...NO_FEEDBACK, flashOnStart: true };
    const start = padEffects(notes, 1, feedback, 0).get(60);
    expect(start?.flash).toBe(1);
    const later = padEffects(notes, 1 + FLASH_MS / 2000, feedback, 0).get(60);
    expect(later?.flash).toBeCloseTo(0.5);
    expect(padEffects(notes, 1.5, feedback, 0).get(60)?.flash).toBe(0);
  });

  it("does not flash at the start of a note without the song clock flash", () => {
    expect(padEffects(notes, 1, NO_FEEDBACK, 0).get(60)?.flash).toBe(0);
  });

  it("pulses the pads of the waiting keys, also those without a note", () => {
    const feedback: PadFeedback = { ...NO_FEEDBACK, pulse: [64, 76] };
    const effects = padEffects(notes, 0, feedback, PULSE_PERIOD_MS / 4);
    expect(effects.get(64)?.pulse).toBeCloseTo(1);
    expect(effects.get(76)?.pulse).toBeCloseTo(1);
  });

  it("flashes the pad of a right key from the cue time", () => {
    const feedback: PadFeedback = {
      ...NO_FEEDBACK,
      cues: [{ pitch: 67, kind: "hit", startMs: 1000 }],
    };
    expect(padEffects(notes, 0, feedback, 1000).get(67)?.flash).toBe(1);
    expect(padEffects(notes, 0, feedback, 1000).get(67)?.wrong).toBe(0);
  });

  it("flashes the pad of a wrong key red from the cue time", () => {
    const feedback: PadFeedback = {
      ...NO_FEEDBACK,
      cues: [{ pitch: 67, kind: "wrong", startMs: 1000 }],
    };
    const effect = padEffects(notes, 0, feedback, 1000 + FLASH_MS / 2).get(67);
    expect(effect?.wrong).toBeCloseTo(0.5);
    expect(effect?.flash).toBe(0);
  });
});
