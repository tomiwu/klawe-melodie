import { describe, expect, it } from "vitest";
import {
  VISIBLE_SECONDS,
  blockRect,
  clipAtHitLine,
  createLayout,
  isVisible,
} from "../render/layout";
import { KEYBOARD_BACK_Z } from "./camera";
import {
  FAR_Z,
  HIT_Z,
  UNITS_PER_SECOND,
  backZ,
  frontZ,
  isOnTrack,
} from "./timing";

const NOTE = { startSec: 10, durationSec: 1.5 };

describe("track timing", () => {
  it("puts the hit line behind the hands, on the keys", () => {
    expect(HIT_Z).toBeGreaterThan(KEYBOARD_BACK_Z);
    expect(FAR_Z).toBeLessThan(KEYBOARD_BACK_Z);
  });

  it("puts the front end of a bar on the hit line at the start time", () => {
    expect(frontZ(NOTE, 10)).toBe(HIT_Z);
  });

  it("puts a note that starts in 4 seconds at the far end", () => {
    expect(frontZ(NOTE, 10 - VISIBLE_SECONDS)).toBeCloseTo(FAR_Z, 10);
    expect(isOnTrack(NOTE, 10 - VISIBLE_SECONDS + 0.001)).toBe(true);
    expect(isOnTrack(NOTE, 10 - VISIBLE_SECONDS)).toBe(false);
  });

  it("moves the bar towards the player", () => {
    expect(frontZ(NOTE, 8)).toBeLessThan(frontZ(NOTE, 9));
    expect(frontZ(NOTE, 9) - frontZ(NOTE, 8)).toBeCloseTo(UNITS_PER_SECOND, 10);
  });

  it("makes the length of a bar the duration times the scale", () => {
    expect(frontZ(NOTE, 8) - backZ(NOTE, 8)).toBeCloseTo(
      NOTE.durationSec * UNITS_PER_SECOND,
      10,
    );
  });

  it("clips the bar at the hit line while the note sounds", () => {
    expect(frontZ(NOTE, 10.5)).toBe(HIT_Z);
    expect(HIT_Z - backZ(NOTE, 10.5)).toBeCloseTo(
      (NOTE.durationSec - 0.5) * UNITS_PER_SECOND,
      10,
    );
    expect(isOnTrack(NOTE, 10.5)).toBe(true);
  });

  it("drops the bar when the note has ended", () => {
    expect(backZ(NOTE, 11.5)).toBeCloseTo(HIT_Z, 10);
    expect(isOnTrack(NOTE, 11.5)).toBe(false);
    expect(isOnTrack(NOTE, 12)).toBe(false);
  });

  it("keeps a stopped bar on the hit line in a waiting mode", () => {
    for (let frame = 0; frame < 5; frame += 1) {
      expect(frontZ(NOTE, 10)).toBe(HIT_Z);
      expect(isOnTrack(NOTE, 10)).toBe(true);
    }
  });
});

describe("same timing as the 2D view", () => {
  const layout = createLayout(900, 600);
  const metres = layout.hitY / (HIT_Z - FAR_Z);

  it.each([6, 8.2, 9.99, 10, 10.4, 11.2])(
    "matches the 2D block at %f s",
    (songSec) => {
      const full = blockRect(layout, NOTE, songSec);
      const visible = isVisible(layout, full);
      const clipped = clipAtHitLine(layout, full);
      expect(isOnTrack(NOTE, songSec)).toBe(visible && clipped !== null);
      if (clipped === null) return;
      const front = (clipped.y + clipped.height - layout.hitY) / metres;
      const back = (clipped.y - layout.hitY) / metres;
      expect(frontZ(NOTE, songSec) - HIT_Z).toBeCloseTo(front, 8);
      expect(Math.max(backZ(NOTE, songSec), FAR_Z) - HIT_Z).toBeCloseTo(
        Math.max(back, FAR_Z - HIT_Z),
        8,
      );
    },
  );
});
