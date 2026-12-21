import { describe, expect, it } from "vitest";
import { DEMO_NOTES, DEMO_SPEED, DEMO_START_MS_BEFORE_FIRST } from "./demo";

describe("demo song", () => {
  it("is the C major scale from middle C to the next C", () => {
    expect(DEMO_NOTES.map((note) => note.pitch)).toEqual([
      60, 62, 64, 65, 67, 69, 71, 72,
    ]);
  });

  it("plays one note after another without overlap", () => {
    for (const [index, note] of DEMO_NOTES.entries()) {
      const next = DEMO_NOTES[index + 1];
      if (next)
        expect(note.startSec + note.durationSec).toBeLessThan(next.startSec);
    }
  });

  it("starts at full speed with the first block already falling", () => {
    expect(DEMO_SPEED).toBe(100);
    expect(DEMO_NOTES[0]?.startSec).toBe(DEMO_START_MS_BEFORE_FIRST / 1000);
  });
});
