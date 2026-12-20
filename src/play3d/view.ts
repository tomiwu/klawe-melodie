import type { Camera, Scene } from "three";
import type { GameScene } from "../render/blocks";
import type { HandCue } from "../hand/guide";
import { initialPose, stepPose, type HandPose } from "../hand/motion";
import { createLoop, type Surface } from "../render/loop";
import type { PlayScene } from "./scene";

export const MAX_PIXEL_RATIO = 2;
export const MAX_STEP_MS = 100;

export function cappedPixelRatio(ratio: number): number {
  return Math.min(Math.max(ratio, 1), MAX_PIXEL_RATIO);
}

interface RendererLike {
  render: (scene: Scene, camera: Camera) => void;
}

interface PlayViewDeps {
  scene: PlayScene;
  sceneAt: (nowMs: number) => GameScene | null;
  cue: () => HandCue | null;
  renderer: RendererLike;
  surface: Surface;
  clock: { now: () => number };
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  controls?: { update: () => void };
}

export interface PlayView {
  mark: PlayScene["mark"];
  pick: PlayScene["pick"];
  bars: PlayScene["bars"];
  hand: PlayScene["hand"];
  pads: PlayScene["pads"];
  start: () => void;
  stop: () => void;
}

export function createPlayView(deps: PlayViewDeps): PlayView {
  let pose: HandPose | null = null;
  let lastMs: number | null = null;

  const moveHand = (nowMs: number): void => {
    const cue = deps.cue();
    const step = Math.min(nowMs - (lastMs ?? nowMs), MAX_STEP_MS);
    lastMs = nowMs;
    pose = stepPose(pose ?? initialPose(cue), cue, step);
    deps.scene.setHand(pose, cue);
  };

  const loop = createLoop({
    surface: deps.surface,
    clock: deps.clock,
    requestFrame: deps.requestFrame,
    cancelFrame: deps.cancelFrame,
    draw: (frame) => {
      const game = deps.sceneAt(frame.nowMs);
      moveHand(frame.nowMs);
      deps.scene.update(game, frame.nowMs);
      deps.scene.fit(frame.size.width / Math.max(frame.size.height, 1));
      deps.controls?.update();
      deps.renderer.render(deps.scene.scene, deps.scene.camera);
    },
  });
  return {
    mark: deps.scene.mark,
    pick: deps.scene.pick,
    bars: deps.scene.bars,
    hand: deps.scene.hand,
    pads: deps.scene.pads,
    start: () => {
      pose = null;
      lastMs = null;
      loop.start();
    },
    stop: loop.stop,
  };
}
