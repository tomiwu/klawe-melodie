import type { Camera, Scene } from "three";
import { describe, expect, it } from "vitest";
import type { PlayScene } from "./scene";
import { MAX_PIXEL_RATIO, cappedPixelRatio, createPlayView } from "./view";

function setup() {
  let now = 0;
  let callback: (() => void) | null = null;
  const fits: number[] = [];
  const rendered: [Scene, Camera][] = [];
  const resized: { width: number; height: number }[] = [];
  const marks: string[] = [];
  const cancelled: number[] = [];
  const scene = {
    scene: {},
    camera: {},
    fit: (aspect: number) => fits.push(aspect),
    mark: (pitch: number, kind: string, on: boolean) =>
      marks.push(`${String(pitch)} ${kind} ${String(on)}`),
    pick: () => 64,
  } as unknown as PlayScene;
  const view = createPlayView({
    scene,
    renderer: { render: (s, c) => rendered.push([s, c]) },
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
  return { view, frame, fits, rendered, resized, marks, cancelled, scene };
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
