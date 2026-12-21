import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openTracker } from "./hand-tracking-client";
import type {
  FrameStamp,
  TrackingReply,
  TrackingResult,
} from "./hand-tracking-protocol";

const baseUrl = "https://example.test/app/";
const publish = vi.fn<(result: TrackingResult) => void>();
const failed = vi.fn<() => void>();
const images: Image[] = [];

class Image {
  close = vi.fn();
  constructor() {
    images.push(this);
  }
}

class Port {
  static current: Port;
  postMessage = vi.fn();
  terminate = vi.fn();
  onerror = () => undefined;
  onmessageerror = () => undefined;
  onmessage = vi.fn<(event: { data: TrackingReply }) => void>();

  constructor() {
    Port.current = this;
  }
}

function stamp(captureId: number): FrameStamp {
  return {
    captureId,
    t: 15 * captureId,
    sourceTimestampMs: 13 * captureId,
    timestampSource: "presentation",
    presentedFrames: captureId + 20,
  };
}

function result(captureId: number): TrackingReply {
  return {
    kind: "result",
    result: {
      ...stamp(captureId),
      raw: { landmarks: [], handedness: [] },
      frameAcquireMs: 0.3,
      workerEnqueueMs: 16,
      workerStartMs: 17,
      workerPublishMs: 21,
      detectMs: 4,
      inferenceSize: [640, 360],
      delegate: "GPU",
    },
  };
}

function start() {
  return openTracker(baseUrl, publish, failed);
}

async function ready() {
  const opening = start();
  const port = Port.current;
  port.onmessage({ data: { kind: "ready" } });
  const tracker = await opening;
  const video = new HTMLVideoElement();
  return {
    port,
    video,
    offer: (id: number) => {
      tracker.offer(video, stamp(id));
    },
    close: tracker.close,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  images.length = 0;
  vi.stubGlobal("Worker", Port);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      readonly tag = true;
    },
  );
  vi.stubGlobal("VideoFrame", Image);
  vi.stubGlobal("createImageBitmap", undefined);
  vi.stubGlobal(
    "HTMLVideoElement",
    class {
      readyState = 2;
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each(["Worker", "OffscreenCanvas", "VideoFrame"])(
  "rejects when %s is missing and no alternative exists",
  async (name) => {
    vi.stubGlobal(name, undefined);
    await expect(start()).rejects.toThrow("unavailable");
    expect(failed).not.toHaveBeenCalled();
  },
);

it("rejects startup errors once, including late worker events", async () => {
  const opening = start();
  const port = Port.current;
  port.onerror();
  port.onmessageerror();
  port.onmessage({ data: { kind: "ready" } });
  await expect(opening).rejects.toThrow("failed to start");
  expect(port.terminate).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
});

it("rejects when the worker cannot receive the startup request", async () => {
  vi.stubGlobal(
    "Worker",
    class extends Port {
      constructor() {
        super();
        this.postMessage.mockImplementation(() => {
          throw new Error("failed");
        });
      }
    },
  );
  await expect(start()).rejects.toThrow("failed to start");
  expect(Port.current.terminate).toHaveBeenCalledOnce();
});

it("terminates a stalled initialization", async () => {
  const opening = start();
  vi.advanceTimersByTime(30000);
  await expect(opening).rejects.toThrow("failed to start");
  expect(Port.current.terminate).toHaveBeenCalledOnce();
});

it("transfers one active and only the newest pending image and metadata", async () => {
  const { port, offer, close, video } = await ready();
  expect(port.postMessage).toHaveBeenCalledWith({
    kind: "open",
    baseUrl,
    timeOrigin: performance.timeOrigin,
  });
  Object.assign(video, { readyState: 1 });
  offer(1);
  expect(images).toHaveLength(0);
  Object.assign(video, { readyState: 2 });
  offer(1);
  offer(2);
  offer(3);
  offer(3);
  offer(2);
  expect(images).toHaveLength(3);
  expect(images[1]?.close).toHaveBeenCalledOnce();
  expect(port.postMessage).toHaveBeenCalledTimes(2);
  expect(port.postMessage).toHaveBeenLastCalledWith(
    {
      kind: "frame",
      stamp: stamp(1),
      image: images[0],
      frameAcquireMs: 0,
      workerEnqueueMs: 0,
    },
    [images[0]],
  );
  vi.advanceTimersByTime(23);
  port.onmessage({ data: result(1) });
  expect(publish).toHaveBeenCalledWith({
    ...stamp(1),
    raw: { landmarks: [], handedness: [] },
    frameAcquireMs: 0.3,
    workerEnqueueMs: 16,
    workerStartMs: 17,
    workerPublishMs: 21,
    mainReceiveMs: 23,
    detectMs: 4,
    delegate: "GPU",
    inferenceSize: [640, 360],
  });
  expect(port.postMessage).toHaveBeenLastCalledWith(
    {
      kind: "frame",
      stamp: stamp(3),
      image: images[2],
      frameAcquireMs: 0,
      workerEnqueueMs: 23,
    },
    [images[2]],
  );
  port.onmessage({ data: result(3) });
  offer(4);
  offer(5);
  close();
  close();
  offer(6);
  expect(images).toHaveLength(5);
  expect(images[4]?.close).toHaveBeenCalledOnce();
  expect(images[3]?.close).not.toHaveBeenCalled();
  expect(port.postMessage).toHaveBeenLastCalledWith({ kind: "close" });
  port.onmessage({ data: result(4) });
  expect(publish).toHaveBeenCalledTimes(2);
  port.onmessage({ data: { kind: "closed" } });
  expect(port.terminate).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("releases an untransferred frame and stops when postMessage throws", async () => {
  const { port, offer } = await ready();
  port.postMessage.mockImplementation(() => {
    throw new Error("cannot transfer");
  });
  offer(1);
  expect(images[0]?.close).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledOnce();
  expect(port.terminate).toHaveBeenCalledOnce();
});

it("releases pending frames and force-stops a failed worker", async () => {
  const { port, offer } = await ready();
  offer(1);
  offer(2);
  port.onmessage({ data: { kind: "failed" } });
  expect(images[1]?.close).toHaveBeenCalledOnce();
  expect(failed).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(1000);
  expect(port.terminate).toHaveBeenCalledOnce();
});

it("allows only one bitmap creation at a time and keeps its original stamp", async () => {
  vi.stubGlobal("VideoFrame", undefined);
  const bitmap = Promise.withResolvers<Image>();
  const create = vi.fn(() => bitmap.promise);
  vi.stubGlobal("createImageBitmap", create);
  const { port, offer, video } = await ready();
  offer(1);
  offer(2);
  expect(create).toHaveBeenCalledExactlyOnceWith(video);
  vi.advanceTimersByTime(3);
  const image = new Image();
  bitmap.resolve(image);
  await bitmap.promise;
  expect(port.postMessage).toHaveBeenLastCalledWith(
    {
      kind: "frame",
      stamp: stamp(1),
      image,
      frameAcquireMs: 3,
      workerEnqueueMs: 3,
    },
    [image],
  );
});

it("falls back to bitmaps if constructing video frames throws", async () => {
  vi.stubGlobal("VideoFrame", function BrokenVideoFrame() {
    throw new Error("unsupported");
  });
  vi.stubGlobal("createImageBitmap", () => Promise.resolve(new Image()));
  const { offer, close } = await ready();
  offer(1);
  await Promise.resolve();
  offer(2);
  close();
  await Promise.resolve();
  expect(images[0]?.close).not.toHaveBeenCalled();
  expect(images[1]?.close).toHaveBeenCalledOnce();
  expect(failed).not.toHaveBeenCalled();
});

it.each([true, false])(
  "handles bitmap rejection after close: %s",
  async (stop) => {
    vi.stubGlobal("VideoFrame", undefined);
    vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error("lost")));
    const { offer, close } = await ready();
    offer(1);
    if (stop) close();
    await Promise.resolve();
    expect(failed).toHaveBeenCalledTimes(stop ? 0 : 1);
  },
);
