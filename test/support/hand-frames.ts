import type {
  HandFrame,
  Point,
  Side,
  TrackedHand,
} from "../../src/camera/types";

const FINGER_SPREAD = 0.03;
const FINGER_COUNT = 5;

export function handWith(
  side: Side,
  finger: number,
  point: Point,
  score = 0.9,
): TrackedHand {
  const tips = Array.from({ length: FINGER_COUNT }, (_, index) => ({
    x: point.x + (index + 1 - finger) * FINGER_SPREAD,
    y: point.y - Math.abs(index + 1 - finger) * FINGER_SPREAD,
  }));
  return { side, score, tips };
}

export function frameOf(atMs: number, ...hands: TrackedHand[]): HandFrame {
  return { atMs, hands };
}

export function shifted(frame: HandFrame, dx: number, dy: number): HandFrame {
  return {
    atMs: frame.atMs,
    hands: frame.hands.map((hand) => ({
      ...hand,
      tips: hand.tips.map((tip) => ({ x: tip.x + dx, y: tip.y + dy })),
    })),
  };
}
