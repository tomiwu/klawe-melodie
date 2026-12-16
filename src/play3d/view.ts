import type { Camera, Scene } from "three";
import { createLoop, type Surface } from "../render/loop";
import type { PlayScene } from "./scene";

export const MAX_PIXEL_RATIO = 2;

export function cappedPixelRatio(ratio: number): number {
  return Math.min(Math.max(ratio, 1), MAX_PIXEL_RATIO);
}

export interface RendererLike {
  render: (scene: Scene, camera: Camera) => void;
}

interface PlayViewDeps {
  scene: PlayScene;
  renderer: RendererLike;
  surface: Surface;
  clock: { now: () => number };
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
}

export interface PlayView {
  mark: PlayScene["mark"];
  pick: PlayScene["pick"];
  start: () => void;
  stop: () => void;
}

export function createPlayView(deps: PlayViewDeps): PlayView {
  const loop = createLoop({
    surface: deps.surface,
    clock: deps.clock,
    requestFrame: deps.requestFrame,
    cancelFrame: deps.cancelFrame,
    draw: (frame) => {
      deps.scene.fit(frame.size.width / Math.max(frame.size.height, 1));
      deps.renderer.render(deps.scene.scene, deps.scene.camera);
    },
  });
  return {
    mark: deps.scene.mark,
    pick: deps.scene.pick,
    start: loop.start,
    stop: loop.stop,
  };
}
