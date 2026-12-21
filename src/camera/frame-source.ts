import type { FrameRequest, FrameStamp } from "./hand-tracking-protocol";

type Capture = Pick<FrameRequest, "image" | "stamp" | "frameAcquireMs">;

export function frameSource(
  send: (request: FrameRequest) => void,
  failed: () => void,
) {
  let videoFrames = typeof VideoFrame === "function";
  let latestId = -Infinity;
  let closed = false;
  let creating = false;
  let active = false;
  let pending: Capture | undefined;

  function dispatch() {
    if (active || !pending) return;
    const capture = pending;
    pending = undefined;
    active = true;
    try {
      send({ kind: "frame", ...capture, workerEnqueueMs: performance.now() });
    } catch {
      capture.image.close();
      failed();
    }
  }

  function acquired(image: Capture["image"], stamp: FrameStamp, start: number) {
    if (closed) {
      image.close();
      return;
    }
    pending = { image, stamp, frameAcquireMs: performance.now() - start };
    dispatch();
  }

  async function bitmap(
    video: HTMLVideoElement,
    stamp: FrameStamp,
    start: number,
  ) {
    creating = true;
    try {
      acquired(await createImageBitmap(video), stamp, start);
    } catch {
      if (!closed) failed();
    } finally {
      creating = false;
    }
  }

  function acquire(video: HTMLVideoElement, stamp: FrameStamp) {
    const start = performance.now();
    if (videoFrames) {
      try {
        const timestamp = Math.round(stamp.sourceTimestampMs * 1000);
        acquired(new VideoFrame(video, { timestamp }), stamp, start);
        return;
      } catch {
        videoFrames = false;
      }
    }
    void bitmap(video, stamp, start);
  }

  function offer(video: HTMLVideoElement, stamp: FrameStamp) {
    if (closed || creating || video.readyState < 2) return;
    if (stamp.captureId <= latestId) return;
    latestId = stamp.captureId;
    pending?.image.close();
    pending = undefined;
    acquire(video, stamp);
  }

  return {
    offer,
    complete() {
      active = false;
      dispatch();
    },
    close() {
      closed = true;
      pending?.image.close();
      pending = undefined;
    },
  };
}
