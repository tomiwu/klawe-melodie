import type { Camera as RenderCamera, Scene } from "three";
import type { Camera } from "../world/camera";
import type { GameScene } from "../render/blocks";
import type { HandCue } from "../hand/guide";
import { initialPose, stepPose, type HandPose } from "../hand/motion";
import { createLoop, type Surface } from "../render/loop";
import type { Display } from "./projection";
import { limitShadows, type PlayScene } from "./scene";

export const MAX_PIXEL_RATIO = 2;
export const MAX_STEP_MS = 100;

export function cappedPixelRatio(ratio: number, fast = false): number {
  return fast ? 1 : Math.min(Math.max(ratio, 1), MAX_PIXEL_RATIO);
}

interface RendererLike {
  domElement?: { style: Pick<CSSStyleDeclaration, "transform" | "clipPath"> };
  setPixelRatio?: (ratio: number) => void;
  render: (scene: Scene, camera: RenderCamera) => void;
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
  registeredCamera?: () => Camera | undefined;
  fast?: boolean;
  beforeRender?: () => void;
  afterRender?: () => void;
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

function renderSurface({ fast, renderer, scene, surface }: PlayViewDeps) {
  if (!fast) return surface;
  renderer.setPixelRatio?.(1);
  limitShadows(scene.scene);
  return { ...surface, pixelRatio: () => 1 };
}

function canvasFrame({ renderer, scene }: PlayViewDeps) {
  const style = renderer.domElement?.style;
  let previous: Display | undefined;
  return (display: Display) => {
    if (!style) return scene.camera;
    if (display !== previous) {
      style.transform = display.transform;
      style.clipPath = display.clipPath;
      previous = display;
    }
    return display.camera;
  };
}

function cameraForFrame(deps: PlayViewDeps) {
  const applyFrame = canvasFrame(deps);
  return (aspect: number) => {
    const matched = deps.scene.viewpoint() === "matched";
    const source = matched ? deps.registeredCamera?.() : undefined;
    const display = deps.scene.fit(aspect, source);
    if (!matched) deps.controls?.update();
    return applyFrame(display);
  };
}

export function createPlayView(deps: PlayViewDeps): PlayView {
  let pose: HandPose | null = null;
  let lastMs: number | null = null;
  const camera = cameraForFrame(deps);

  const moveHand = (nowMs: number): void => {
    const cue = deps.cue();
    const step = Math.min(nowMs - (lastMs ?? nowMs), MAX_STEP_MS);
    lastMs = nowMs;
    pose = stepPose(pose ?? initialPose(cue), cue, step);
    deps.scene.setHand(pose, cue);
  };

  const loop = createLoop({
    surface: renderSurface(deps),
    clock: deps.clock,
    requestFrame: deps.requestFrame,
    cancelFrame: deps.cancelFrame,
    draw: (frame) => {
      const game = deps.sceneAt(frame.nowMs);
      moveHand(frame.nowMs);
      deps.scene.update(game, frame.nowMs);
      const aspect = frame.size.width / Math.max(frame.size.height, 1);
      const view = camera(aspect);
      deps.beforeRender?.();
      deps.renderer.render(deps.scene.scene, view);
      deps.afterRender?.();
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
