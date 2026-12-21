import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DepthReply } from "./browser-depth-protocol";

const library = vi.hoisted(() => ({
  pipeline: vi.fn(),
  RawImage: class {
    constructor(
      readonly data: Uint8ClampedArray,
      readonly width: number,
      readonly height: number,
      readonly channels: number,
    ) {}
  },
}));
vi.mock("@huggingface/transformers", () => library);

const port = {
  onmessage: vi.fn<(event: { data: object }) => void>(),
  postMessage: vi.fn<(message: DepthReply, options?: object) => void>(),
};

async function next() {
  const message = Promise.withResolvers<DepthReply>();
  port.postMessage.mockImplementationOnce((reply) => {
    message.resolve(reply);
  });
  return message.promise;
}

async function start(webgpu = true) {
  await import("./browser-depth-worker");
  const started = next();
  port.onmessage({ data: { kind: "open", webgpu } });
  return started;
}

function frame(id: number) {
  return {
    kind: "frame",
    id,
    width: 4,
    height: 2,
    rgba: new Uint8ClampedArray(32),
  };
}

const estimator = vi.fn<(image: object) => Promise<object>>();

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("self", port);
  estimator.mockResolvedValue({
    predicted_depth: { dims: [1, 2, 2], data: Float32Array.of(1, 2, 3, 4) },
  });
  library.pipeline.mockResolvedValue(estimator);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("loads the small model with q4f16 on WebGPU", async () => {
  expect(await start()).toEqual({ kind: "ready", backend: "webgpu" });
  expect(library.pipeline).toHaveBeenCalledWith(
    "depth-estimation",
    "onnx-community/depth-anything-v2-small",
    { device: "webgpu", dtype: "q4f16" },
  );
});

it("uses WASM with q8 when WebGPU is missing or fails", async () => {
  expect(await start(false)).toEqual({ kind: "ready", backend: "wasm" });
  expect(library.pipeline).toHaveBeenCalledOnce();
  expect(library.pipeline).toHaveBeenCalledWith(
    "depth-estimation",
    expect.any(String),
    { device: "wasm", dtype: "q8" },
  );
});

it("falls back to WASM after a WebGPU load error", async () => {
  library.pipeline.mockRejectedValueOnce(new Error("no adapter"));
  expect(await start()).toEqual({ kind: "ready", backend: "wasm" });
  expect(library.pipeline).toHaveBeenCalledTimes(2);
});

it("reports failure when no backend loads", async () => {
  library.pipeline.mockRejectedValue(new Error("offline"));
  expect(await start()).toEqual({ kind: "failed" });
});

it("ignores a frame request before the model is open and other opens", async () => {
  await import("./browser-depth-worker");
  port.onmessage({ data: frame(1) });
  port.onmessage({ data: { kind: "close" } });
  expect(port.postMessage).not.toHaveBeenCalled();
});

it("returns depth resampled to the frame size with transfer", async () => {
  await start();
  const depth = next();
  port.onmessage({ data: frame(7) });
  const reply = await depth;
  expect(reply.kind).toBe("depth");
  if (reply.kind !== "depth") return;
  expect(reply.id).toBe(7);
  expect(Array.from(reply.inverse)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
  expect(reply.ms).toBeGreaterThanOrEqual(0);
  expect(port.postMessage).toHaveBeenLastCalledWith(reply, {
    transfer: [reply.inverse.buffer],
  });
  const image = estimator.mock.calls[0]?.[0];
  expect(image).toMatchObject({ width: 4, height: 2, channels: 4 });
});

it("falls back to the frame size when the tensor has no dimensions", async () => {
  estimator.mockResolvedValue({
    predicted_depth: { dims: [], data: new Float32Array(8).fill(3) },
  });
  await start();
  const depth = next();
  port.onmessage({ data: frame(1) });
  const reply = await depth;
  expect(reply.kind === "depth" && reply.inverse.length).toBe(8);
});

it("reports an error for a failed frame and stops after close", async () => {
  await start();
  estimator.mockRejectedValueOnce(new Error("device lost"));
  const failed = next();
  port.onmessage({ data: frame(2) });
  expect(await failed).toEqual({ kind: "error", id: 2 });
  const closed = next();
  port.onmessage({ data: { kind: "close" } });
  expect(await closed).toEqual({ kind: "closed" });
  port.onmessage({ data: frame(3) });
  expect(estimator).toHaveBeenCalledOnce();
});

it("never reads WebGPU when the open request has WebGPU off", async () => {
  vi.stubGlobal("navigator", {
    get gpu() {
      throw new Error("WebGPU must not be read");
    },
  });
  expect(await start(false)).toEqual({ kind: "ready", backend: "wasm" });
  expect(library.pipeline).toHaveBeenCalledOnce();
  expect(library.pipeline).toHaveBeenCalledWith(
    "depth-estimation",
    "onnx-community/depth-anything-v2-small",
    { device: "wasm", dtype: "q8" },
  );
});
