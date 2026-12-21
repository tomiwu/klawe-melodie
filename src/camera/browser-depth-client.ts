import type {
  DepthFrameRequest,
  DepthReply,
  DepthRequest,
  DepthStatus,
} from "./browser-depth-protocol";
import workerUrl from "./browser-depth-worker.ts?worker&url";
import type { BrowserSource } from "../live-options";
import type { Raster } from "../world/point-cloud";

export const MIN_GAP_MS = 85;

type Waiter = {
  resolve: (inverse: Float32Array) => void;
  reject: (error: Error) => void;
};

export function webgpuAvailable() {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function browserDepth(
  report: (status: DepthStatus) => void,
  source: BrowserSource,
  now: () => number = () => performance.now(),
) {
  let worker: Worker | undefined;
  let ready = false;
  let broken = false;
  let backend: "webgpu" | "wasm" = "wasm";
  let nextId = 0;
  let lastStart = -Infinity;
  const waiting = new Map<number, Waiter>();

  function settle(id: number, act: (waiter: Waiter) => void) {
    const waiter = waiting.get(id);
    waiting.delete(id);
    if (waiter) act(waiter);
  }

  function fail() {
    broken = true;
    worker?.terminate();
    report({ state: "failed" });
    for (const id of [...waiting.keys()])
      settle(id, (w) => {
        w.reject(new Error("Depth model unavailable"));
      });
  }

  function receive({ data }: MessageEvent<DepthReply>) {
    if (data.kind === "ready") {
      ready = true;
      backend = data.backend;
    } else if (data.kind === "depth") {
      report({ state: "ready", backend, ms: data.ms });
      settle(data.id, (w) => {
        w.resolve(data.inverse);
      });
    } else if (data.kind === "error")
      settle(data.id, (w) => {
        w.reject(new Error("Depth failed"));
      });
    else if (data.kind === "failed") fail();
  }

  function open() {
    worker = new Worker(workerUrl, { type: "module" });
    worker.onmessage = receive;
    worker.onerror = worker.onmessageerror = fail;
    report({ state: "loading" });
    worker.postMessage({
      kind: "open",
      webgpu: source === "browser" && webgpuAvailable(),
    } satisfies DepthRequest);
  }

  function request(port: Worker, { width, height, rgba }: Raster) {
    return new Promise<Float32Array>((resolve, reject) => {
      const id = ++nextId;
      const copy = rgba.slice();
      waiting.set(id, { resolve, reject });
      port.postMessage(
        {
          kind: "frame",
          id,
          width,
          height,
          rgba: copy,
        } satisfies DepthFrameRequest,
        [copy.buffer],
      );
    });
  }

  async function infer(raster: Raster) {
    if (broken) throw new Error("Depth model unavailable");
    if (!worker) open();
    if (!ready || !worker) throw new Error("Depth model loading");
    const delay = lastStart + MIN_GAP_MS - now();
    if (delay > 0) await sleep(delay);
    lastStart = now();
    return request(worker, raster);
  }

  function close() {
    worker?.terminate();
    worker = undefined;
    broken = true;
    report({ state: "idle" });
    for (const id of [...waiting.keys()])
      settle(id, (w) => {
        w.reject(new Error("Depth closed"));
      });
  }

  return { infer, close };
}

export type BrowserDepth = ReturnType<typeof browserDepth>;
