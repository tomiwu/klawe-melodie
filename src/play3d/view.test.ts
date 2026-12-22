import { Group, PerspectiveCamera, Scene, type Camera } from "three";
import { cloudLayer } from "./cloud";
import { roomLayer } from "./room-layer";
import { skeletonOverlay } from "./skeleton";
import { describe, expect, it } from "vitest";
import type { HandCue } from "../hand/guide";
import type { HandPose } from "../hand/motion";
import type { GameScene } from "../render/blocks";
import { NO_FEEDBACK } from "../render/pads";
import { handOpacity } from "./opacity";
import type { PlayScene } from "./scene";
import {
  MAX_PIXEL_RATIO,
  MAX_STEP_MS,
  cappedPixelRatio,
  createPlayView,
} from "./view";

function setup(withControls = true) {
  let now = 0;
  let callback: (() => void) | null = null;
  const fits: number[] = [];
  const rendered: [Scene, Camera][] = [];
  const resized: { width: number; height: number }[] = [];
  const marks: string[] = [];
  const updates: (GameScene | null)[] = [];
  const times: number[] = [];
  const hands: { pose: HandPose; cue: HandCue | null }[] = [];
  const cues: (HandCue | null)[] = [
    { index: 0, pitch: 67, position: 0, finger: 5, hand: null, thumb: 60 },
  ];
  const game: GameScene = {
    notes: [],
    songSec: 1,
    hints: false,
    large: false,
    shake: null,
    pads: NO_FEEDBACK,
  };
  const order: string[] = [];
  const cancelled: number[] = [];
  const scene: PlayScene = {
    opacity: handOpacity(),
    setContacts: () => undefined,
    scene: new Scene(),
    models: new Group(),
    handModels: new Group(),
    cloud: cloudLayer(),
    roomLayer: roomLayer(),
    setRoomLayer: () => undefined,
    skeleton: skeletonOverlay(),
    camera: new PerspectiveCamera(),
    keys: new Map(),
    lanes: new Map(),
    fit: (aspect: number) => fits.push(aspect),
    update: (next: GameScene | null, nowMs: number) => {
      order.push("update");
      updates.push(next);
      times.push(nowMs);
    },
    setHand: (pose: HandPose, next: HandCue | null) => {
      order.push("hand");
      hands.push({ pose, cue: next });
    },
    bars: () => [],
    setKeyTravel: () => undefined,
    mark: (pitch: number, kind: string, on: boolean) =>
      marks.push(`${String(pitch)} ${kind} ${String(on)}`),
    hand: () => ({
      visible: false,
      x: 0,
      finger: null,
      hand: null,
      mirrored: false,
      down: [],
    }),
    pads: () => [],
    pick: () => 64,
    viewpoint: () => "top",
    setViewpoint: () => undefined,
    setFreeCamera: () => undefined,
    target: () => ({ x: 0, y: 0, z: 0 }),
  };
  const view = createPlayView({
    scene,
    controls: withControls
      ? { update: () => order.push("controls") }
      : undefined,
    sceneAt: (nowMs) => (nowMs > 16 ? null : game),
    cue: () => cues[0] ?? null,
    renderer: {
      render: (s, c) => {
        order.push("render");
        rendered.push([s, c]);
      },
    },
    surface: {
      cssSize: () => ({ width: 900, height: 300 }),
      pixelRatio: () => 2,
      resize: (pixels) => resized.push(pixels),
    },
    clock: { now: () => now },
    requestFrame: (next) => {
      callback = next;
      return 7;
    },
    cancelFrame: (id) => cancelled.push(id),
  });
  const frame = (): void => {
    now += 16;
    const next = callback;
    callback = null;
    next?.();
  };
  return {
    view,
    frame,
    fits,
    rendered,
    resized,
    marks,
    cancelled,
    scene,
    updates,
    game,
    order,
    times,
    hands,
    cues,
  };
}

describe("play view", () => {
  it("draws nothing before start", () => {
    const { rendered } = setup();
    expect(rendered).toHaveLength(0);
  });

  it("fits the camera to the size and renders each frame", () => {
    const { view, frame, fits, rendered, resized, scene } = setup();
    view.start();
    frame();
    frame();
    expect(fits).toEqual([3, 3]);
    expect(rendered).toHaveLength(2);
    expect(rendered[0]?.[0]).toBe(scene.scene);
    expect(rendered[0]?.[1]).toBe(scene.camera);
    expect(resized).toEqual([{ width: 1800, height: 600 }]);
  });

  it("updates the scene from the game before each render", () => {
    const { view, frame, updates, game, order } = setup();
    view.start();
    frame();
    frame();
    expect(updates).toEqual([game, null]);
    expect(order).toEqual([
      "hand",
      "update",
      "controls",
      "render",
      "hand",
      "update",
      "controls",
      "render",
    ]);
  });

  it("gives the scene the frame time and the pose of the hand", () => {
    const { view, frame, times, hands, cues } = setup();
    view.start();
    frame();
    frame();
    expect(times).toEqual([16, 32]);
    expect(hands[0]?.cue).toBe(cues[0]);
    expect(hands[0]?.pose.index).toBe(0);
    expect(hands[1]?.pose.down[4]).toBeGreaterThan(hands[0]?.pose.down[4] ?? 1);
  });

  it("limits one step of the hand and starts again after a stop", () => {
    const { view, frame, hands } = setup();
    view.start();
    frame();
    view.stop();
    view.start();
    frame();
    expect(hands[1]?.pose.down[4]).toBe(0);
    expect(MAX_STEP_MS).toBe(100);
  });

  it("renders without controls", () => {
    const { view, frame, rendered } = setup(false);
    view.start();
    frame();
    expect(rendered).toHaveLength(1);
  });

  it("stops the loop", () => {
    const { view, frame, rendered, cancelled } = setup();
    view.start();
    frame();
    view.stop();
    expect(cancelled).toEqual([7]);
    frame();
    expect(rendered).toHaveLength(1);
  });

  it("passes the marks and the picks to the scene", () => {
    const { view, marks } = setup();
    view.mark(60, "pressed", true);
    expect(marks).toEqual(["60 pressed true"]);
    expect(view.pick(0, 0)).toBe(64);
  });
});

describe("pixel ratio", () => {
  it("is at most 2 and at least 1", () => {
    expect(MAX_PIXEL_RATIO).toBe(2);
    expect(cappedPixelRatio(3)).toBe(2);
    expect(cappedPixelRatio(1.5)).toBe(1.5);
    expect(cappedPixelRatio(0.5)).toBe(1);
  });
});
