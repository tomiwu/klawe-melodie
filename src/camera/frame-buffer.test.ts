import { describe, expect, it } from "vitest";
import { createFrameBuffer } from "./frame-buffer";
import type { HandFrame } from "./types";

const frame = (atMs: number): HandFrame => ({ atMs, hands: [] });

describe("createFrameBuffer", () => {
  it("is empty at the start", () => {
    const buffer = createFrameBuffer(300);
    expect(buffer.closest(0, 1000)).toBeNull();
    expect(buffer.size()).toBe(0);
  });

  it("returns the frame closest in time", () => {
    const buffer = createFrameBuffer(300);
    for (const at of [100, 200, 300]) buffer.push(frame(at));
    expect(buffer.closest(190, 250)?.atMs).toBe(200);
    expect(buffer.closest(260, 250)?.atMs).toBe(300);
    expect(buffer.closest(120, 250)?.atMs).toBe(100);
  });

  it("returns nothing when the closest frame is too far", () => {
    const buffer = createFrameBuffer(300);
    buffer.push(frame(100));
    expect(buffer.closest(1000, 250)).toBeNull();
  });

  it("keeps only the last window of frames", () => {
    const buffer = createFrameBuffer(300);
    for (const at of [0, 100, 200, 300, 400, 500]) buffer.push(frame(at));
    expect(buffer.size()).toBe(4);
    expect(buffer.closest(0, 50)).toBeNull();
    expect(buffer.closest(200, 50)?.atMs).toBe(200);
  });

  it("forgets everything on clear", () => {
    const buffer = createFrameBuffer(300);
    buffer.push(frame(100));
    buffer.clear();
    expect(buffer.size()).toBe(0);
  });
});
