import type { GameScene } from "../render/blocks";
import { shakeOffset } from "../render/shake";
import type { BarFrame } from "./bars";

export const SHAKE_UNITS_PER_PX = 0.02;

export function barFrameOf(
  game: GameScene | null,
  nowMs: number,
): BarFrame | null {
  if (game === null) return null;
  const { shake } = game;
  return {
    notes: game.notes,
    songSec: game.songSec,
    hints: game.hints,
    large: game.large,
    finger: game.finger ?? null,
    sway: shake && {
      index: shake.index,
      offset: shakeOffset(nowMs - shake.startMs) * SHAKE_UNITS_PER_PX,
    },
  };
}
