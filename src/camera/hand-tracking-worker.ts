import { HandLandmarker } from "@mediapipe/tasks-vision";
import loader from "@mediapipe/tasks-vision/vision_wasm_module_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url";
import { frameFitter } from "./frame-fit";
import type {
  FrameRequest,
  OpenRequest,
  TrackingReply,
  TrackingRequest,
  TrackingResult,
} from "./hand-tracking-protocol";

function reply(message: TrackingReply) {
  self.postMessage(message);
}

async function detector(baseUrl: string, delegate: TrackingResult["delegate"]) {
  const modelAssetPath = `${baseUrl}camera/hand_landmarker.task`;
  const wasmLoaderPath = `${loader}#${delegate}`;
  const landmarker = await HandLandmarker.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      canvas: new OffscreenCanvas(1, 1),
      baseOptions: { modelAssetPath, delegate },
      runningMode: "VIDEO",
      numHands: 2,
    },
  );
  return { landmarker, delegate };
}

async function initialize({ baseUrl, timeOrigin }: OpenRequest) {
  const offset = performance.timeOrigin - timeOrigin;
  const { landmarker, delegate } = await detector(baseUrl, "GPU").catch(() =>
    detector(baseUrl, "CPU"),
  );
  let previous = -Infinity;
  const fit = frameFitter();

  function detect({
    image,
    stamp,
    frameAcquireMs,
    workerEnqueueMs,
  }: FrameRequest) {
    const workerStartMs = performance.now() + offset;
    try {
      previous = Math.max(stamp.sourceTimestampMs, previous + 1);
      const start = performance.now();
      const { image: surface, size } = fit(image);
      const raw = landmarker.detectForVideo(surface, previous);
      const detectMs = performance.now() - start;
      reply({
        kind: "result",
        result: {
          ...stamp,
          frameAcquireMs,
          workerEnqueueMs,
          workerStartMs,
          workerPublishMs: performance.now() + offset,
          raw,
          detectMs,
          delegate,
          inferenceSize: [size.width, size.height],
        },
      });
    } catch {
      reply({ kind: "failed" });
    } finally {
      image.close();
    }
  }

  self.onmessage = ({ data }: MessageEvent<TrackingRequest>) => {
    if (data.kind === "frame") {
      detect(data);
      return;
    }
    landmarker.close();
    reply({ kind: "closed" });
  };
  reply({ kind: "ready" });
}

self.onmessage = ({ data }: MessageEvent<OpenRequest>) => {
  void initialize(data).catch(() => {
    reply({ kind: "failed" });
  });
};
