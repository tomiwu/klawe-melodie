import type { Camera, Scene } from "three";
import { createLoop, type Surface } from "../render/loop";
import type { HandCue } from "./guide";
import { initialPose, stepPose, type HandPose } from "./motion";
import type { HandScene } from "./scene";

export const MAX_STEP_MS = 100;

export interface RendererLike {
  render: (scene: Scene, camera: Camera) => void;
}

interface HandViewDeps {
  scene: HandScene;
  renderer: RendererLike;
  surface: Surface;
  clock: { now: () => number };
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
}

export interface HandView {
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
      pose = null;
      lastMs = null;
      loop.start();
    },
    stop: loop.stop,
  };
}
