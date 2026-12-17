import { describe, expect, it } from "vitest";
import type { GameScene } from "../render/blocks";
import { NO_FEEDBACK } from "../render/pads";
import { SHAKE_MS, shakeOffset } from "../render/shake";
import { SHAKE_UNITS_PER_PX, barFrameOf } from "./frame";

const game = (extra: Partial<GameScene> = {}): GameScene => ({
  notes: [{ pitch: 60, startSec: 0, durationSec: 1 }],
  songSec: 0.5,
  hints: true,
  large: false,
  shake: null,
  pads: NO_FEEDBACK,
  ...extra,
});

describe("bar frame", () => {
  it("is null without a game", () => {
    expect(barFrameOf(null, 0)).toBeNull();
  });

  it("copies the notes, the song time and the display options", () => {
    const scene = game({ large: true, hints: false });
    const frame = barFrameOf(scene, 0);
    expect(frame?.notes).toBe(scene.notes);
    expect(frame?.songSec).toBe(0.5);
    expect(frame?.large).toBe(true);
    expect(frame?.hints).toBe(false);
    expect(frame?.sway).toBeNull();
    expect(frame?.finger).toBeNull();
  });

  it("keeps the finger of the current note", () => {
    const frame = barFrameOf(game({ finger: { index: 0, number: 4 } }), 0);
    expect(frame?.finger).toEqual({ index: 0, number: 4 });
  });

  it("turns the 2D shake into a sideways move of the same note", () => {
    const shake = { index: 3, startMs: 1000 };
    const at = 1000 + SHAKE_MS / 12;
    const frame = barFrameOf(game({ shake }), at);
    expect(frame?.sway?.index).toBe(3);
    expect(frame?.sway?.offset).toBeCloseTo(
      shakeOffset(SHAKE_MS / 12) * SHAKE_UNITS_PER_PX,
    );
    expect(Math.abs(frame?.sway?.offset ?? 0)).toBeGreaterThan(0);
    expect(barFrameOf(game({ shake }), 1000 + SHAKE_MS)?.sway?.offset).toBe(0);
  });
});
