import { expect, it, vi } from "vitest";
import {
  ATTEMPTS,
  attemptsFor,
  DEPTH_MODEL,
  openEstimator,
  resample,
} from "./depth-estimator";

it("prefers q4f16 on WebGPU and falls back to q8 on WASM", () => {
  expect(DEPTH_MODEL).toBe("onnx-community/depth-anything-v2-small");
  expect(ATTEMPTS.map((a) => [a.device, a.dtype])).toEqual([
    ["webgpu", "q4f16"],
    ["wasm", "q8"],
  ]);
  expect(attemptsFor(true)).toHaveLength(2);
  expect(attemptsFor(false).map((a) => a.backend)).toEqual(["wasm"]);
});

it("opens the first backend that loads", async () => {
  const run = vi.fn();
  const load = vi.fn().mockResolvedValue(run);
  const estimator = await openEstimator(load, true);
  expect(estimator).toEqual({ backend: "webgpu", run });
  expect(load).toHaveBeenCalledOnce();
});

it("falls back to WASM when WebGPU fails to load", async () => {
  const run = vi.fn();
  const load = vi
    .fn()
    .mockRejectedValueOnce(new Error("no adapter"))
    .mockResolvedValueOnce(run);
  const estimator = await openEstimator(load, true);
  expect(estimator.backend).toBe("wasm");
  expect(load).toHaveBeenLastCalledWith(
    expect.objectContaining({ dtype: "q8" }),
  );
});

it("fails when no backend loads", async () => {
  const load = vi.fn().mockRejectedValue(new Error("offline"));
  await expect(openEstimator(load, true)).rejects.toThrow("unavailable");
  expect(load).toHaveBeenCalledTimes(2);
});

it("resamples a depth map to the requested size", () => {
  const source = { width: 2, height: 2, data: [1, 2, 3, 4] };
  expect(Array.from(resample(source, { width: 2, height: 2 }))).toEqual([
    1, 2, 3, 4,
  ]);
  expect(Array.from(resample(source, { width: 4, height: 2 }))).toEqual([
    1, 1, 2, 2, 3, 3, 4, 4,
  ]);
  expect(resample(source, { width: 1, height: 1 })[0]).toBe(1);
});
