import { describe, expect, it } from "vitest";
import {
  backingSize,
  createLoop,
  type Frame,
  type Size,
  type Surface,
} from "./loop";

interface Harness {
  surface: Surface & { css: Size; ratio: number; resizes: Size[] };
  frames: Frame[];
  time: { ms: number };
  pending: (() => void)[];
  cancelled: number[];
  run: () => void;
  loop: ReturnType<typeof createLoop>;
}

function harness(): Harness {
  const surface = {
    css: { width: 800, height: 600 },
    ratio: 1,
    resizes: [] as Size[],
    cssSize() {
      return this.css;
    },
    pixelRatio() {
      return this.ratio;
    },
    resize(size: Size) {
      this.resizes.push(size);
    },
  };
  const frames: Frame[] = [];
  const time = { ms: 0 };
  const pending: (() => void)[] = [];
  const cancelled: number[] = [];
  const loop = createLoop({
    surface,
    clock: { now: () => time.ms },
    requestFrame: (callback) => pending.push(callback),
    cancelFrame: (id) => cancelled.push(id),
    draw: (frame) => frames.push(frame),
  });
  const run = (): void => {
    pending.shift()?.();
  };
  return { surface, frames, time, pending, cancelled, run, loop };
}

describe("backingSize", () => {
  it("multiplies the CSS size by the pixel ratio and rounds", () => {
    expect(backingSize({ width: 800, height: 600 }, 2)).toEqual({
      width: 1600,
      height: 1200,
    });
    expect(backingSize({ width: 101, height: 51 }, 1.5)).toEqual({
      width: 152,
      height: 77,
    });
  });
});

describe("createLoop", () => {
  it("draws nothing before start", () => {
    const h = harness();
    expect(h.frames).toHaveLength(0);
    expect(h.pending).toHaveLength(0);
  });

  it("draws the state for the current clock time on each frame", () => {
    const h = harness();
    h.loop.start();
    h.time.ms = 16;
    h.run();
    h.time.ms = 33;
    h.run();
    expect(h.frames.map((frame) => frame.nowMs)).toEqual([16, 33]);
    expect(h.frames[0]?.size).toEqual({ width: 800, height: 600 });
    expect(h.frames[0]?.pixelRatio).toBe(1);
  });

  it("sizes the backing store for the pixel ratio", () => {
    const h = harness();
    h.surface.ratio = 2;
    h.loop.start();
    h.run();
    expect(h.surface.resizes).toEqual([{ width: 1600, height: 1200 }]);
  });

  it("resizes only when the size or the ratio changes", () => {
    const h = harness();
    h.loop.start();
    h.run();
    h.run();
    expect(h.surface.resizes).toHaveLength(1);
    h.surface.css = { width: 1000, height: 500 };
    h.run();
    expect(h.surface.resizes).toHaveLength(2);
    expect(h.surface.resizes[1]).toEqual({ width: 1000, height: 500 });
    h.surface.ratio = 2;
    h.run();
    expect(h.surface.resizes).toHaveLength(3);
    expect(h.surface.resizes[2]).toEqual({ width: 2000, height: 1000 });
  });

  it("stops: no more frames and the pending frame is cancelled", () => {
    const h = harness();
    h.loop.start();
    h.run();
    const framesBefore = h.frames.length;
    h.loop.stop();
    expect(h.cancelled).toHaveLength(1);
    h.run();
    expect(h.frames).toHaveLength(framesBefore);
  });

  it("ignores a second start", () => {
    const h = harness();
    h.loop.start();
    h.loop.start();
    expect(h.pending).toHaveLength(1);
  });

  it("can start again after stop", () => {
    const h = harness();
    h.loop.start();
    h.loop.stop();
    h.loop.start();
    h.run();
    expect(h.frames).toHaveLength(1);
  });
});
