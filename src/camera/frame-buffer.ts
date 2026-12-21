import type { HandFrame } from "./types";

export interface FrameBuffer {
  push: (frame: HandFrame) => void;
  closest: (atMs: number, maxGapMs: number) => HandFrame | null;
  size: () => number;
  clear: () => void;
}

function gap(frame: HandFrame, atMs: number): number {
  return Math.abs(frame.atMs - atMs);
}

export function createFrameBuffer(windowMs: number): FrameBuffer {
  let frames: HandFrame[] = [];
  return {
    push: (frame) => {
      frames = [...frames, frame].filter(
        (item) => item.atMs >= frame.atMs - windowMs,
      );
    },
    closest: (atMs, maxGapMs) => {
      const sorted = frames
        .toReversed()
        .sort((a, b) => gap(a, atMs) - gap(b, atMs));
      const best = sorted[0];
      return best !== undefined && gap(best, atMs) <= maxGapMs ? best : null;
    },
    size: () => frames.length,
    clear: () => {
      frames = [];
    },
  };
}
