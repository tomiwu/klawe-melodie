// The loop of the hand view (issue 34). It joins the scene, the motion and a
// renderer. The renderer is behind a small interface, so tests need no WebGL.
import type { Camera, Scene } from "three";
import { createLoop, type Surface } from "../render/loop";
import type { HandCue } from "./guide";
import { initialPose, stepPose, type HandPose } from "./motion";
import type { HandScene } from "./scene";

// One step of the motion is at most this long. A hidden tab can pause the
// frames, and the hand must not jump afterwards.
export const MAX_STEP_MS = 100;

// What the view needs from the Three.js renderer.
export interface RendererLike {
  render: (scene: Scene, camera: Camera) => void;
}

export interface HandViewDeps {
  scene: HandScene;
  renderer: RendererLike;
  surface: Surface;
  clock: { now: () => number };
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
}

export interface HandView {
  // The cue of the current note. Null: no cue, the hand rests.
  setCue: (cue: HandCue | null) => void;
  start: () => void;
  stop: () => void;
}

export function createHandView(deps: HandViewDeps): HandView {
  let cue: HandCue | null = null;
  let pose: HandPose | null = null;
  let lastMs: number | null = null;

  const draw = (nowMs: number, width: number, height: number): void => {
    const step = Math.min(nowMs - (lastMs ?? nowMs), MAX_STEP_MS);
    lastMs = nowMs;
    pose = stepPose(pose ?? initialPose(cue), cue, step);
    deps.scene.fit(width / Math.max(height, 1));
    deps.scene.apply(pose, cue);
    deps.renderer.render(deps.scene.scene, deps.scene.camera);
  };

  const loop = createLoop({
    surface: deps.surface,
    clock: deps.clock,
    requestFrame: deps.requestFrame,
    cancelFrame: deps.cancelFrame,
    draw: (frame) => {
      draw(frame.nowMs, frame.size.width, frame.size.height);
    },
  });

  return {
    setCue: (next) => {
      cue = next;
    },
    start: () => {
      // The hand starts over the first cue after a pause.
      pose = null;
      lastMs = null;
      loop.start();
    },
    stop: loop.stop,
  };
}
