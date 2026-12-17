import { describe, expect, it } from "vitest";
import type { HandCue } from "./guide";
import { handX } from "./layout";
import { POSITIONS } from "./positions";
import { initialPose, stepPose, type HandPose } from "./motion";

const cue = (
  index: number,
  position: number,
  finger: number | null,
): HandCue => ({
  index,
  pitch: 60,
  position,
  finger,
  hand: null,
  thumb: POSITIONS[position]?.keys[0] ?? 60,
});

function run(pose: HandPose, target: HandCue | null, ms: number): HandPose {
  let next = pose;
  for (let spent = 0; spent < ms; spent += 20)
    next = stepPose(next, target, 20);
  return next;
}

describe("initial pose", () => {
  it("puts the hand over the position of the first cue, with no finger down", () => {
    const pose = initialPose(cue(0, 2, 1));
    expect(pose.x).toBe(handX(2));
    expect(pose.down).toEqual([0, 0, 0, 0, 0]);
  });

  it("puts the hand over the first position without a cue", () => {
    expect(initialPose(null).x).toBe(handX(0));
  });
});

describe("finger press", () => {
  it("lowers the finger of the cue and keeps the other fingers up", () => {
    const pose = run(initialPose(cue(0, 0, 3)), cue(0, 0, 3), 600);
    expect(pose.down[2]).toBeGreaterThan(0.99);
    expect(pose.down[0]).toBe(0);
    expect(pose.down[4]).toBe(0);
  });

  it("moves a little in one step, not all the way", () => {
    const pose = stepPose(initialPose(cue(0, 0, 3)), cue(0, 0, 3), 16);
    expect(pose.down[2]).toBeGreaterThan(0);
    expect(pose.down[2]).toBeLessThan(0.5);
  });

  it("lifts the old finger and presses the new one on the next note", () => {
    const first = run(initialPose(cue(0, 0, 3)), cue(0, 0, 3), 600);
    const next = run(first, cue(1, 0, 5), 600);
    expect(next.down[2]).toBeLessThan(0.01);
    expect(next.down[4]).toBeGreaterThan(0.99);
  });

  it("presses again when the next note uses the same finger", () => {
    const first = run(initialPose(cue(0, 0, 3)), cue(0, 0, 3), 600);
    const again = stepPose(first, cue(1, 0, 3), 16);
    expect(again.down[2]).toBeLessThan(0.5);
    expect(again.index).toBe(1);
  });

  it("lifts every finger when there is no cue", () => {
    const first = run(initialPose(cue(0, 0, 3)), cue(0, 0, 3), 600);
    const lifted = run(first, null, 600);
    expect(lifted.down.every((value) => value < 0.01)).toBe(true);
  });

  it("lifts every finger when the key has no finger", () => {
    const first = run(initialPose(cue(0, 0, 3)), cue(0, 0, 3), 600);
    const lifted = run(first, cue(1, 0, null), 600);
    expect(lifted.down.every((value) => value < 0.01)).toBe(true);
  });
});

describe("hand slide", () => {
  it("slides to the new position and stops there", () => {
    const start = initialPose(cue(0, 0, 5));
    const half = run(start, cue(1, 1, 1), 100);
    expect(half.x).toBeGreaterThan(handX(0));
    expect(half.x).toBeLessThan(handX(1));
    const end = run(start, cue(1, 1, 1), 2000);
    expect(end.x).toBeCloseTo(handX(1), 2);
  });

  it("does not slide inside a position", () => {
    const pose = run(initialPose(cue(0, 1, 1)), cue(1, 1, 4), 1000);
    expect(pose.x).toBe(handX(1));
  });

  it("stays where it is without a cue", () => {
    const pose = run(initialPose(cue(0, 2, 1)), null, 1000);
    expect(pose.x).toBe(handX(2));
  });

  it("does not move for a zero or a negative time step", () => {
    const start = initialPose(cue(0, 0, 5));
    expect(stepPose(start, cue(1, 3, 1), 0).x).toBe(start.x);
    expect(stepPose(start, cue(1, 3, 1), -50).x).toBe(start.x);
  });
});
