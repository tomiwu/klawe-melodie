import { expect, it, vi } from "vitest";
import type { RenderTiming } from "../tracking/telemetry";
import { gpuTimer } from "./gpu-timer";

const extension = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };

function context() {
  return {
    QUERY_RESULT: 0x8866 as const,
    QUERY_RESULT_AVAILABLE: 0x8867 as const,
    createQuery: vi.fn<() => WebGLQuery | null>(() => ({})),
    deleteQuery: vi.fn(),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    getParameter: vi.fn(() => false),
    getQueryParameter: vi.fn<() => number | boolean>(() => false),
  };
}

it("reads GPU time only after completion and updates the submitted frame", () => {
  const gl = context();
  const timer = gpuTimer(gl, extension);
  const sample: RenderTiming = {};
  timer.begin()?.(sample);
  expect(timer.begin()).toBeUndefined();
  expect(gl.createQuery).toHaveBeenCalledTimes(1);
  expect(sample.gpuFrameMs).toBeUndefined();
  gl.getQueryParameter.mockReturnValueOnce(true).mockReturnValueOnce(4500000);
  const next: RenderTiming = {};
  timer.begin()?.(next);
  expect(sample).toEqual({ gpuFrameMs: 4.5, gpuDisjoint: false });
  gl.getParameter.mockReturnValue(true);
  gl.getQueryParameter.mockReturnValueOnce(true);
  timer.begin()?.({});
  expect(next).toEqual({ gpuDisjoint: true });
  timer.clear();
  timer.clear();
  expect(gl.deleteQuery).toHaveBeenCalledTimes(3);
});

it("skips missing extensions and unavailable queries", () => {
  const gl = context();
  expect(gpuTimer(gl, null).begin()).toBeUndefined();
  gl.createQuery.mockReturnValue(null);
  expect(gpuTimer(gl, extension).begin()).toBeUndefined();
  expect(gl.beginQuery).not.toHaveBeenCalled();
});
