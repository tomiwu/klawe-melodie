import type { Camera, Scene } from "three";
import { describe, expect, it } from "vitest";
import { createHandView, MAX_STEP_MS, type RendererLike } from "./view";
import type { HandCue } from "./guide";
import { handX } from "./layout";
import type { HandPose } from "./motion";
import type { HandScene } from "./scene";

const cue = (index: number, position: number, finger: number): HandCue => ({
  index,
  pitch: 60,
  position,
  finger,
});

function setup() {
  let now = 0;
  let size = { width: 900, height: 300 };
  let callback: (() => void) | null = null;
  const poses: (HandPose | null)[] = [];
  const cues: (HandCue | null)[] = [];
  const fits: number[] = [];
  const rendered: [Scene, Camera][] = [];
  const resized: { width: number; height: number }[] = [];
  const cancelled: number[] = [];
  const scene = { scene: {}, camera: {} } as unknown as HandScene;
  scene.apply = (pose, current) => {
    poses.push(pose);
    cues.push(current);
  };
  scene.fit = (aspect) => fits.push(aspect);
  const renderer: RendererLike = {
    render: (s, c) => rendered.push([s, c]),
  };
  const view = createHandView({
    scene,
    renderer,
    surface: {
      cssSize: () => size,
      pixelRatio: () => 1,
      resize: (pixels) => resized.push(pixels),
    },
    clock: { now: () => now },
    requestFrame: (next) => {
      callback = next;
      return 7;
    },
    cancelFrame: (id) => cancelled.push(id),
  });
  const frame = (at: number): void => {
    now = at;
    const next = callback;
    callback = null;
    next?.();
  };
  return {
    view,
    frame,
    poses,
    cues,
    fits,
    rendered,
    resized,
    cancelled,
    scene,
    setSize: (next: typeof size) => {
      size = next;
    },
    isRunning: () => callback !== null,
  };
}

describe("hand view loop", () => {
  it("draws nothing before start", () => {
    const { rendered, isRunning } = setup();
    expect(rendered).toHaveLength(0);
    expect(isRunning()).toBe(false);
  });

  it("renders the scene with its camera on each frame", () => {
    const { view, frame, rendered, scene } = setup();
    view.start();
    frame(0);
    frame(16);
    expect(rendered).toHaveLength(2);
    expect(rendered[0]?.[0]).toBe(scene.scene);
    expect(rendered[0]?.[1]).toBe(scene.camera);
  });

  it("sizes the surface and fits the camera to the aspect", () => {
    const { view, frame, resized, fits, setSize } = setup();
    view.start();
    frame(0);
    expect(resized).toEqual([{ width: 900, height: 300 }]);
    expect(fits.at(-1)).toBe(3);
    setSize({ width: 300, height: 0 });
    frame(16);
    expect(fits.at(-1)).toBe(300);
  });

  it("starts the hand over the first cue, with the finger up", () => {
    const { view, frame, poses } = setup();
    view.setCue(cue(0, 2, 3));
    view.start();
    frame(0);
    expect(poses[0]?.x).toBe(handX(2));
    expect(poses[0]?.down.every((value) => value < 0.1)).toBe(true);
  });

  it("presses the finger of the cue over the frames", () => {
    const { view, frame, poses, cues } = setup();
    view.setCue(cue(0, 0, 3));
    view.start();
    for (let at = 0; at <= 400; at += 16) frame(at);
    expect(poses.at(-1)?.down[2]).toBeGreaterThan(0.9);
    expect(cues.at(-1)).toEqual(cue(0, 0, 3));
  });

  it("slides the hand to a new position", () => {
    const { view, frame, poses } = setup();
    view.setCue(cue(0, 0, 5));
    view.start();
    frame(0);
    view.setCue(cue(1, 1, 1));
    for (let at = 16; at <= 2000; at += 16) frame(at);
    expect(poses.at(-1)?.x).toBeCloseTo(handX(1), 1);
  });

  it("limits one step, so a pause of the frames does not jump", () => {
    const { view, frame, poses } = setup();
    view.setCue(cue(0, 0, 5));
    view.start();
    frame(0);
    view.setCue(cue(1, 3, 1));
    frame(60_000);
    const jump = (poses.at(-1)?.x ?? 0) - handX(0);
    const full = handX(3) - handX(0);
    expect(jump).toBeGreaterThan(0);
    expect(jump).toBeLessThan(full);
    expect(MAX_STEP_MS).toBe(100);
  });

  it("rests over the first position without a cue", () => {
    const { view, frame, poses } = setup();
    view.start();
    frame(0);
    expect(poses[0]?.x).toBe(handX(0));
  });

  it("stops the frames and starts again with a fresh pose", () => {
    const { view, frame, cancelled, isRunning, poses } = setup();
    view.setCue(cue(0, 3, 1));
    view.start();
    frame(0);
    view.stop();
    expect(cancelled).toEqual([7]);
    expect(isRunning()).toBe(true);
    view.setCue(cue(5, 1, 2));
    view.start();
    frame(10_000);
    expect(poses.at(-1)?.x).toBe(handX(1));
  });
});
