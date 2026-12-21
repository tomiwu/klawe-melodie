import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TrackingReply } from "./hand-tracking-protocol";

const create = vi.hoisted(() => vi.fn());
vi.mock("@mediapipe/tasks-vision", () => ({
  HandLandmarker: { createFromOptions: create },
}));

const port = {
  onmessage: vi.fn<(event: { data: object }) => void>(),
  postMessage: vi.fn<(message: TrackingReply) => void>(),
};
const raw = { landmarks: [], handedness: [], worldLandmarks: [] };
const now = vi.fn(() => 20);
const landmarker = {
  detectForVideo: vi.fn(() => raw),
  close: vi.fn(),
};
const baseUrl = "https://example.test/app/";

async function start() {
  await import("./hand-tracking-worker");
  const started = Promise.withResolvers<TrackingReply>();
  port.postMessage.mockImplementationOnce(started.resolve);
  port.onmessage({ data: { kind: "open", baseUrl, timeOrigin: 100 } });
  return started.promise;
}

function detect(captureId: number, size: object = {}) {
  const image = { close: vi.fn(), ...size };
  const stamp = {
    captureId,
    sourceTimestampMs: 65,
    timestampSource: "capture",
    t: 67,
  };
  port.onmessage({
    data: {
      kind: "frame",
      image,
      stamp,
      frameAcquireMs: 1,
      workerEnqueueMs: 68,
    },
  });
  expect(image.close).toHaveBeenCalledOnce();
  return { image, stamp };
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubGlobal("self", port);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      readonly tag = true;
    },
  );
  vi.stubGlobal("performance", { timeOrigin: 150, now });
  create.mockResolvedValue(landmarker);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("initializes two-hand GPU video tracking and maps execution times to main", async () => {
  expect(await start()).toEqual({ kind: "ready" });
  expect(create).toHaveBeenCalledTimes(1);
  const [files, opts] = create.mock.calls[0] as [
    { wasmLoaderPath: string; wasmBinaryPath: string },
    {
      canvas: unknown;
      baseOptions: { modelAssetPath: string; delegate: string };
      runningMode: string;
      numHands: number;
    },
  ];
  expect(files.wasmLoaderPath).toMatch(/vision_wasm_module_internal.*#GPU$/);
  expect(files.wasmBinaryPath).toContain("vision_wasm_module_internal.wasm");
  expect(opts.canvas).toBeInstanceOf(OffscreenCanvas);
  expect(opts.baseOptions).toEqual({
    modelAssetPath: `${baseUrl}camera/hand_landmarker.task`,
    delegate: "GPU",
  });
  expect(opts.runningMode).toBe("VIDEO");
  expect(opts.numHands).toBe(2);
  now
    .mockReturnValueOnce(20)
    .mockReturnValueOnce(21)
    .mockReturnValueOnce(27)
    .mockReturnValueOnce(28);
  const { image, stamp } = detect(1);
  expect(landmarker.detectForVideo).toHaveBeenCalledWith(image, 65);
  expect(port.postMessage).toHaveBeenLastCalledWith({
    kind: "result",
    result: {
      ...stamp,
      raw,
      frameAcquireMs: 1,
      workerEnqueueMs: 68,
      workerStartMs: 70,
      workerPublishMs: 78,
      detectMs: 6,
      delegate: "GPU",
      inferenceSize: [0, 0],
    },
  });
  const second = detect(2);
  expect(landmarker.detectForVideo).toHaveBeenLastCalledWith(second.image, 66);
  port.onmessage({ data: { kind: "close" } });
  expect(landmarker.close).toHaveBeenCalledOnce();
  expect(port.postMessage).toHaveBeenLastCalledWith({ kind: "closed" });
});

it("reinitializes the module for CPU in the same worker if GPU fails", async () => {
  create.mockRejectedValueOnce(new Error("GPU unsupported"));
  expect(await start()).toEqual({ kind: "ready" });
  expect(create).toHaveBeenCalledTimes(2);
  const [cpuFiles, cpuOpts] = create.mock.calls[1] as [
    { wasmLoaderPath: string },
    { baseOptions: { delegate: string } },
  ];
  expect(cpuFiles.wasmLoaderPath).toMatch(/#CPU$/);
  expect(cpuOpts.baseOptions.delegate).toBe("CPU");
  detect(1);
  const lastReply = port.postMessage.mock.calls.at(-1)?.[0];
  expect(lastReply?.kind).toBe("result");
  if (lastReply?.kind === "result") {
    expect(lastReply.result.delegate).toBe("CPU");
  }
});

it("reports failure when neither delegate starts", async () => {
  create.mockRejectedValue(new Error("unavailable"));
  expect(await start()).toEqual({ kind: "failed" });
  expect(create).toHaveBeenCalledTimes(2);
});

it("closes the transferred frame even when inference fails", async () => {
  expect(await start()).toEqual({ kind: "ready" });
  landmarker.detectForVideo.mockImplementationOnce(() => {
    throw new Error("detection failed");
  });
  detect(1);
  expect(port.postMessage).toHaveBeenLastCalledWith({ kind: "failed" });
});

function lastResult() {
  const message = port.postMessage.mock.calls.at(-1)?.[0];
  return message?.kind === "result" ? message.result : undefined;
}

it("downscales a large frame before detection and still closes the original", async () => {
  const drawImage = vi.fn();
  const canvases: { width: number; height: number }[] = [];
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
        canvases.push(this);
      }
      getContext() {
        return { drawImage };
      }
    },
  );
  await start();
  const { image } = detect(1, { displayWidth: 1280, displayHeight: 720 });
  const scaled = canvases.at(-1);
  expect([scaled?.width, scaled?.height]).toEqual([640, 360]);
  expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 640, 360);
  expect(landmarker.detectForVideo).toHaveBeenCalledWith(scaled, 65);
  expect(lastResult()?.inferenceSize).toEqual([640, 360]);
  const small = detect(2, { displayWidth: 640, displayHeight: 360 });
  expect(landmarker.detectForVideo).toHaveBeenLastCalledWith(small.image, 66);
  expect(drawImage).toHaveBeenCalledTimes(1);
});

it("detects on the original frame when no 2D context is available", async () => {
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return null;
      }
    },
  );
  await start();
  const { image } = detect(1, { displayWidth: 1280, displayHeight: 720 });
  expect(landmarker.detectForVideo).toHaveBeenCalledWith(image, 65);
});

it("downscales a coded-size-only video frame and reports the inference size", async () => {
  const drawImage = vi.fn();
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return { drawImage };
      }
    },
  );
  await start();
  const { image } = detect(1, { codedWidth: 1920, codedHeight: 1080 });
  expect(drawImage).toHaveBeenCalledWith(image, 0, 0, 640, 360);
  expect(lastResult()?.inferenceSize).toEqual([640, 360]);
});

it("reports the unscaled size when no 2D context is available", async () => {
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext() {
        return null;
      }
    },
  );
  await start();
  detect(1, { displayWidth: 1280, displayHeight: 720 });
  expect(lastResult()?.inferenceSize).toEqual([1280, 720]);
});
