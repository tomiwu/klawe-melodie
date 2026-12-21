import { Vector3 } from "three";
import { expect, it, vi } from "vitest";
import { nominal, project } from "../world/camera";
import { board, keyAt, toStage } from "../world/keys";
import { createPlayScene } from "./scene";

const keyboard = board().flatMap((key) => key.top);
const hand = [
  { x: -110, y: 61, z: 33 },
  { x: 0, y: 61, z: 33 },
  { x: 110, y: 61, z: 33 },
  { x: 36, y: 91, z: -28 },
  { x: 19, y: 7, z: -84 },
];

it.each([false, true])(
  "matches projected keys and a wrist sweep to half a pixel, mirrored=%s",
  (mirrored) => {
    const scene = createPlayScene();
    scene.setViewpoint("matched");
    const source = {
      ...nominal(1280, 720, mirrored),
      center: { x: -83, y: 469, z: -565 },
      angles: { x: 0.76, y: 0.15, z: -0.12 },
      halfFov: 0.71,
    };
    for (const [width, height] of [
      [1280, 720],
      [1600, 600],
      [415, 932],
    ] as const) {
      const display = scene.fit(width / height, source);
      const scale = Math.min(width / source.width, height / source.height);
      const mirror = display.transform === "scaleX(-1)" ? -1 : 1;
      expect(display.camera.projectionMatrix.elements[0]).toBeGreaterThan(0);
      expect(scene.camera.position.toArray()).toEqual(
        Object.values(toStage(source.center)),
      );
      for (const point of [...keyboard, ...hand]) {
        const expected = project(source, point);
        const x = width / 2 + (expected.x - source.width / 2) * scale;
        const y = height / 2 + (expected.y - source.height / 2) * scale;
        const stage = new Vector3().copy(toStage(point));
        const ndc = stage.clone().project(scene.camera);
        const drawn = stage.clone().project(display.camera);
        expect(drawn.x * mirror).toBeCloseTo(ndc.x, 10);
        expect(drawn.y).toBeCloseTo(ndc.y, 10);
        expect(
          Math.hypot(
            ((1 + ndc.x) * width) / 2 - x,
            ((1 - ndc.y) * height) / 2 - y,
          ),
        ).toBeLessThanOrEqual(0.5);
        const restored = ndc.unproject(scene.camera);
        expect(restored.distanceTo(stage)).toBeLessThan(1e-9);
      }
    }
  },
);

it("clips the unused image margins and picks in displayed coordinates", () => {
  const scene = createPlayScene();
  const source = nominal(800, 600);
  scene.setViewpoint("matched");
  expect(scene.lanes.get(60)?.parent?.visible).toBe(false);
  expect(scene.models.visible).toBe(true);
  expect(scene.handModels.visible).toBe(true);
  const wide = scene.fit(8 / 3, source);
  expect(wide.clipPath).toBe("inset(0% 25%)");
  const point = { x: keyAt(64).x, y: 0, z: -20 };
  const pixel = project(source, point);
  expect(scene.pick(pixel.x / 800 - 0.5, 1 - pixel.y / 300)).toBe(64);
  expect(scene.pick(0.51, 0)).toBeNull();
  const tall = scene.fit(2 / 3, source);
  expect(tall.clipPath).toBe("inset(25% 0%)");
  expect(scene.pick(0, -0.51)).toBeNull();
});

it("updates the camera only on calibration, aspect or viewpoint changes", () => {
  const scene = createPlayScene();
  const source = nominal();
  scene.setViewpoint("matched");
  const fallback = scene.camera.clone();
  const update = vi.spyOn(scene.camera, "updateProjectionMatrix");
  const first = scene.fit(1, source);
  expect(scene.fit(1, source)).toBe(first);
  expect(update).toHaveBeenCalledTimes(1);
  scene.fit(2, source);
  const fov = scene.camera.fov;
  scene.fit(2, { ...source, halfFov: 0.42 });
  expect(scene.camera.fov).not.toEqual(fov);
  expect(update).toHaveBeenCalledTimes(3);
  const lost = scene.fit(1);
  expect(lost.camera.projectionMatrix).toEqual(fallback.projectionMatrix);
  expect(lost.transform).toBe("");
  scene.fit(1, source);
  scene.setViewpoint("top");
  const top = scene.fit(1, source);
  expect(top.clipPath).toBe("");
  expect(top.transform).toBe("");
  expect(top.camera.projectionMatrix.elements[0]).toBeGreaterThan(0);
  expect(scene.lanes.get(60)?.parent?.visible).toBe(true);
  expect(Number.isFinite(scene.fit(0).camera.fov)).toBe(true);
});
