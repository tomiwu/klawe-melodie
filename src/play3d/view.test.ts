import {
  DirectionalLight,
  Group,
  PerspectiveCamera,
  Scene,
  type Camera,
} from "three";
import { cloudLayer } from "./cloud";
import { roomLayer } from "./room-layer";
import { skeletonOverlay } from "./skeleton";
import { describe, expect, it, vi } from "vitest";
import type { HandCue } from "../hand/guide";
import type { HandPose } from "../hand/motion";
import type { GameScene } from "../render/blocks";
import { NO_FEEDBACK } from "../render/pads";
import { handOpacity } from "./opacity";
import { nominal } from "../world/camera";
import { createPlayScene, type PlayScene } from "./scene";
import {
  MAX_PIXEL_RATIO,
  MAX_STEP_MS,
  cappedPixelRatio,
  createPlayView,
} from "./view";

function setup(withControls = true, fast = false) {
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
    fit: (aspect: number) => {
      fits.push(aspect);
      return { camera: scene.camera, transform: "", clipPath: "" };
    },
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
    fast,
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

  it("caps a fast backing surface even without a WebGL renderer", () => {
    const { view, frame, resized } = setup(false, true);
    view.start();
    frame();
    expect(resized).toEqual([{ width: 900, height: 300 }]);
  });

  it("uses the latest registration and logs only after submission", () => {
    const scene = createPlayScene();
    scene.setViewpoint("matched");
    const source = nominal(1200, 600);
    const registeredCamera = vi.fn(() => source);
    const style = { transform: "", clipPath: "" };
    const order: string[] = [];
    const renderer = {
      domElement: { style },
      setPixelRatio: vi.fn(),
      render: vi.fn<(scene: Scene, camera: Camera) => void>(() => {
        order.push("submit");
      }),
    };
    const resize = vi.fn();
    let frame: () => void = () => undefined;
    const view = createPlayView({
      scene,
      fast: true,
      registeredCamera,
      sceneAt: () => {
        order.push("update");
        return null;
      },
      cue: () => null,
      renderer,
      controls: { update: () => order.push("controls") },
      beforeRender: () => order.push("prepare"),
      afterRender: () => order.push("logged"),
      surface: {
        cssSize: () => ({ width: 600, height: 600 }),
        pixelRatio: () => 2,
        resize,
      },
      clock: { now: () => 12 },
      requestFrame: (callback) => {
        frame = callback;
        return 1;
      },
      cancelFrame: () => undefined,
    });
    view.start();
    frame();
    frame();
    expect(registeredCamera).toHaveBeenCalledTimes(2);
    expect(order).toEqual([
      "update",
      "prepare",
      "submit",
      "logged",
      "update",
      "prepare",
      "submit",
      "logged",
    ]);
    expect(style).toEqual({
      transform: "scaleX(-1)",
      clipPath: "inset(25% 0%)",
    });
    expect(renderer.render.mock.calls[0]?.[1]).not.toBe(scene.camera);
    expect(renderer.setPixelRatio).toHaveBeenCalledWith(1);
    expect(resize).toHaveBeenCalledWith({ width: 600, height: 600 });
    const sun = scene.scene.children.find(
      (light) => light instanceof DirectionalLight && light.castShadow,
    );
    expect(sun).toMatchObject({ shadow: { mapSize: { x: 1024, y: 1024 } } });
    registeredCamera.mockReturnValue({ ...source, mirrored: false });
    frame();
    expect(style.transform).toBe("");
    expect(renderer.render.mock.calls[2]?.[1]).toBe(scene.camera);
    scene.setViewpoint("side");
    frame();
    expect(registeredCamera).toHaveBeenCalledTimes(3);
    expect(style.clipPath).toBe("");
    expect(order.slice(-4)).toEqual([
      "controls",
      "prepare",
      "submit",
      "logged",
    ]);
    view.stop();
  });

  it("still draws the matched fallback before a camera is connected", () => {
    const { scene, view, frame, order } = setup();
    scene.viewpoint = () => "matched";
    view.start();
    frame();
    expect(order).toEqual(["hand", "update", "render"]);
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
    expect(cappedPixelRatio(3, true)).toBe(1);
  });
});
