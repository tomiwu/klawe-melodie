import { frameSource } from "./frame-source";
import type {
  FrameStamp,
  OpenRequest,
  TrackingReply,
  TrackingRequest,
  TrackingResult,
} from "./hand-tracking-protocol";
import workerUrl from "./hand-tracking-worker.ts?worker&url";

interface Tracker {
  offer: (video: HTMLVideoElement, stamp: FrameStamp) => void;
  close: () => void;
}

function available() {
  return (
    typeof Worker === "function" &&
    typeof OffscreenCanvas === "function" &&
    (typeof VideoFrame === "function" ||
      typeof createImageBitmap === "function")
  );
}

function shutdown(worker: Worker) {
  const terminate = () => {
    clearTimeout(timeout);
    worker.terminate();
  };
  const timeout = setTimeout(terminate, 1000);
  worker.onmessage = ({ data }: MessageEvent<TrackingReply>) => {
    if (data.kind === "closed") terminate();
  };
  worker.onerror = worker.onmessageerror = terminate;
  try {
    worker.postMessage({ kind: "close" } satisfies TrackingRequest);
  } catch {
    terminate();
  }
}

export function openTracker(
  baseUrl: string,
  publish: (result: TrackingResult) => void,
  failed: () => void,
): Promise<Tracker> {
  return new Promise((resolve, reject) => {
    if (!available()) throw new Error("Worker tracking unavailable");
    const worker = new Worker(workerUrl, { type: "module" });
    const frames = frameSource((request) => {
      worker.postMessage(request, [request.image]);
    }, fail);
    let ready = false;
    let closed = false;
    const timeout = setTimeout(fail, 30000);

    function close() {
      if (closed) return;
      closed = true;
      clearTimeout(timeout);
      frames.close();
      if (ready) shutdown(worker);
      else worker.terminate();
    }

    function fail() {
      if (closed) return;
      close();
      if (ready) failed();
      else reject(new Error("Worker tracking failed to start"));
    }

    worker.onerror = worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<TrackingReply>) => {
      if (closed) return;
      if (data.kind === "ready") {
        clearTimeout(timeout);
        ready = true;
        resolve({ offer: frames.offer, close });
      } else if (data.kind === "result") {
        const mainReceiveMs = performance.now();
        frames.complete();
        publish({ ...data.result, mainReceiveMs });
      } else fail();
    };
    try {
      worker.postMessage({
        kind: "open",
        baseUrl,
        timeOrigin: performance.timeOrigin,
      } satisfies OpenRequest);
    } catch {
      fail();
    }
  });
}
