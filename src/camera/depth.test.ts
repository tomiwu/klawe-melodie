import { expect, it, vi } from "vitest";
import { nominal } from "../world/camera";
import { depthHeight, depthWidth, videoObservations } from "./depth";

const raster = {
  width: depthWidth,
  height: depthHeight,
  rgba: new Uint8ClampedArray(depthWidth * depthHeight * 4),
};
const frame = (atMs: number) => ({ atMs, hands: [] });

it("sends no depth requests while paused and resumes when active again", async () => {
  const infer = vi.fn(() =>
    Promise.resolve(new Float32Array(depthWidth * depthHeight).fill(0.5)),
  );
  const observations = videoObservations(infer, true, () => 100);
  observations.setActive(false);
  await observations.submit(raster, frame(0));
  expect(infer).not.toHaveBeenCalled();
  expect(observations.depth(100)).toBeUndefined();
  observations.setActive(true);
  await observations.submit(raster, frame(10));
  expect(infer).toHaveBeenCalledTimes(1);
  expect(observations.depth(100)).toBeDefined();
});

it("drops the current depth data and cloud when paused", async () => {
  const infer = () =>
    Promise.resolve(new Float32Array(depthWidth * depthHeight).fill(0.5));
  const observations = videoObservations(infer, true, () => 100);
  const camera = nominal(1280, 720, true);
  await observations.submit(raster, frame(0), camera);
  expect(observations.depth(100)).toBeDefined();
  observations.setActive(false);
  expect(observations.depth(100)).toBeUndefined();
  expect(observations.read(camera, 100)).toBeUndefined();
});
