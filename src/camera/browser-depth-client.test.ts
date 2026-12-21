import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  browserDepth,
  MIN_GAP_MS,
  webgpuAvailable,
} from "./browser-depth-client";
import type { BrowserSource } from "../live-options";
import type {
  DepthReply,
  DepthRequest,
  DepthStatus,
} from "./browser-depth-protocol";

class Port {
  static current: Port;
  postMessage =
    vi.fn<(message: DepthRequest, transfer?: Transferable[]) => void>();
  terminate = vi.fn();
  onerror: () => void = () => undefined;
  onmessageerror: () => void = () => undefined;
  onmessage: (event: { data: DepthReply }) => void = () => undefined;
  constructor() {
    Port.current = this;
  }
}

const raster = {
  width: 2,
  height: 1,
  rgba: new Uint8ClampedArray([1, 2, 3, 4, 5, 6, 7, 8]),
};
const report = vi.fn<(status: DepthStatus) => void>();
let clock = 0;

let source: BrowserSource = "browser";

function client() {
  return browserDepth(report, source, () => clock);
}

function reply(data: DepthReply) {
  Port.current.onmessage({ data });
}

async function opened() {
  const depth = client();
  await expect(depth.infer(raster)).rejects.toThrow("loading");
  reply({ kind: "ready", backend: "webgpu" });
  return depth;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  clock = 0;
  vi.stubGlobal("Worker", Port);
  vi.stubGlobal("navigator", { gpu: {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("detects WebGPU support", () => {
  expect(webgpuAvailable()).toBe(true);
  vi.stubGlobal("navigator", {});
  expect(webgpuAvailable()).toBe(false);
  vi.stubGlobal("navigator", undefined);
  expect(webgpuAvailable()).toBe(false);
});

it("starts the worker on the first request and reports loading", async () => {
  await opened();
  expect(report).toHaveBeenCalledWith({ state: "loading" });
  expect(Port.current.postMessage).toHaveBeenCalledWith({
    kind: "open",
    webgpu: true,
  });
});

it("sends a copy of the raster and resolves the depth reply", async () => {
  const depth = await opened();
  const result = depth.infer(raster);
  const [message, transfer] = Port.current.postMessage.mock.calls.at(-1) ?? [];
  if (message?.kind !== "frame") throw new Error("Expected a frame");
  expect(message).toMatchObject({ width: 2, height: 1 });
  expect(message.rgba).not.toBe(raster.rgba);
  expect(Array.from(message.rgba)).toEqual(Array.from(raster.rgba));
  expect(transfer).toEqual([message.rgba.buffer]);
  const inverse = Float32Array.of(0.5, 0.6);
  reply({ kind: "depth", id: message.id, inverse, ms: 42 });
  expect(await result).toBe(inverse);
  expect(report).toHaveBeenLastCalledWith({
    state: "ready",
    backend: "webgpu",
    ms: 42,
  });
});

it("limits requests to one per minimum gap, newest first", async () => {
  const depth = await opened();
  const first = depth.infer(raster);
  reply({ kind: "depth", id: 1, inverse: new Float32Array(2), ms: 1 });
  await first;
  clock = 20;
  const second = depth.infer(raster);
  await vi.advanceTimersByTimeAsync(MIN_GAP_MS - 21);
  expect(Port.current.postMessage).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  clock = 20 + MIN_GAP_MS;
  expect(Port.current.postMessage).toHaveBeenCalledTimes(3);
  reply({ kind: "depth", id: 2, inverse: new Float32Array(2), ms: 1 });
  await second;
});

it("rejects a frame that the worker could not process", async () => {
  const depth = await opened();
  const result = depth.infer(raster);
  reply({ kind: "error", id: 1 });
  await expect(result).rejects.toThrow("failed");
});

it("ignores a late reply for an unknown frame", async () => {
  await opened();
  reply({ kind: "error", id: 99 });
  reply({ kind: "closed" });
});

it("fails every pending request and stays failed if the model cannot load", async () => {
  const depth = await opened();
  const result = depth.infer(raster);
  reply({ kind: "failed" });
  await expect(result).rejects.toThrow("unavailable");
  expect(report).toHaveBeenLastCalledWith({ state: "failed" });
  expect(Port.current.terminate).toHaveBeenCalledOnce();
  await expect(depth.infer(raster)).rejects.toThrow("unavailable");
});

it("fails on a worker error", async () => {
  await opened();
  Port.current.onerror();
  expect(report).toHaveBeenLastCalledWith({ state: "failed" });
});

it("terminates the worker and rejects waiting requests on close", async () => {
  const depth = await opened();
  const result = depth.infer(raster);
  depth.close();
  await expect(result).rejects.toThrow("closed");
  expect(Port.current.terminate).toHaveBeenCalledOnce();
  expect(report).toHaveBeenLastCalledWith({ state: "idle" });
  await expect(depth.infer(raster)).rejects.toThrow("unavailable");
});

it("closes safely before any request", () => {
  expect(() => {
    client().close();
  }).not.toThrow();
});

it("reports the WASM backend", async () => {
  const depth = client();
  await expect(depth.infer(raster)).rejects.toThrow();
  reply({ kind: "ready", backend: "wasm" });
  const result = depth.infer(raster);
  reply({ kind: "depth", id: 1, inverse: new Float32Array(2), ms: 300 });
  await result;
  expect(report).toHaveBeenLastCalledWith({
    state: "ready",
    backend: "wasm",
    ms: 300,
  });
});

it("never reads WebGPU for the WASM source", async () => {
  source = "wasm";
  vi.stubGlobal("navigator", {
    get gpu() {
      throw new Error("WebGPU must not be read");
    },
  });
  await opened();
  expect(Port.current.postMessage).toHaveBeenCalledWith({
    kind: "open",
    webgpu: false,
  });
  source = "browser";
});
