// Temporary demo: a hard-coded C major scale that falls on the canvas.
// The home screen will replace it later.
import type { FallingNote } from "./render/layout";

export const DEMO_SPEED = 100;

// The first block needs this long to reach the hit line.
export const DEMO_START_MS_BEFORE_FIRST = 800;

const SCALE = [60, 62, 64, 65, 67, 69, 71, 72] as const;
const STEP_SEC = 1;
const LENGTH_SEC = 0.9;
const FIRST_SEC = DEMO_START_MS_BEFORE_FIRST / 1000;

export const DEMO_NOTES: readonly FallingNote[] = SCALE.map((pitch, index) => ({
  pitch,
  startSec: FIRST_SEC + index * STEP_SEC,
  durationSec: LENGTH_SEC,
}));
