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

it.each(["short", "nonfinite"])(
  "backs off from failure time for a %s response",
  async (kind) => {
    const good = new Float32Array(depthWidth * depthHeight).fill(0.5);
    const malformed = kind === "short" ? good.slice(1) : good.with(7, NaN);
    const pending = Promise.withResolvers<typeof good>();
    const infer = vi
      .fn(() => Promise.resolve(good))
      .mockReturnValueOnce(pending.promise);
    let now = 100;
    const store = videoObservations(infer, false, () => now);
    const camera = nominal();
    const request = store.submit(raster, frame(now), camera);
    now = 1050;
    pending.resolve(malformed);
    await request;
    expect(store.status(camera, now)).toBe("unavailable");
    expect(store.depth(now)).toBeUndefined();
    now += 2999;
    await store.submit(raster, frame(now), camera);
    expect(infer).toHaveBeenCalledOnce();
    now++;
    await store.submit(raster, frame(now), camera);
    expect(infer).toHaveBeenCalledTimes(2);
    expect(store.status(camera, now)).toBe("calibrating");
  },
);
