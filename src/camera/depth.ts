import {
  palmColor,
  pointCloud,
  type DepthFrame,
  type PixelCloud,
  type PixelRect,
  type PointCloud,
  type Raster,
} from "../world/point-cloud";
import type { Camera } from "../world/camera";
import type { Output } from "../tracking/session";
import { timeRequest, type Report } from "../tracking/telemetry";
import { handScan } from "../hands3d/scan";
import {
  alignDepth,
  depthAnchors,
  depthTimeoutMs,
  handSizes,
  liveDepth,
} from "../world/alignment";
import { cameraMoved, environmentCloud } from "../world/environment-cloud";
import { lift } from "../world/lift";
import {
  cropRaster,
  depthScheduler,
  mergeDepth,
  normalizedRoi,
  type NormalizedRoi,
  type RefreshMode,
} from "./depth-roi";
import { handMask } from "./hand-mask";
import { pointFilter } from "./point-filter";
import type { HandFrame, TrackedHand } from "./types";

export const depthWidth = 259;
export const depthHeight = 147;

type Submission = {
  captureId: number;
  capturedAtMs: number;
  raster: Raster;
  frame: HandFrame;
  camera?: Camera;
  pose?: Output;
};

export type DepthPair = Required<Submission> & {
  data: DepthFrame;
  aligned: Output;
  pixels: PixelCloud;
  mask: Uint8Array;
};

export type PublishDepth = (pair: DepthPair, cloud: PointCloud) => void;

type DepthEnvironment = Omit<ReturnType<typeof environmentCloud>, "update"> & {
  submit: (pair: DepthPair, publish: PublishDepth) => void;
};

function immediateEnvironment(): DepthEnvironment {
  const scene = environmentCloud();
  return {
    ...scene,
    submit(pair, publish) {
      publish(pair, scene.update(pair.camera, pair.pixels, pair.mask));
    },
  };
}

export type DepthMap = {
  width: number;
  height: number;
  inverse: Float32Array | Uint8Array;
  roi?: NormalizedRoi;
  hz?: number;
};

export function videoRaster() {
  const canvas = document.createElement("canvas");
  const width = (canvas.width = depthWidth);
  const height = (canvas.height = depthHeight);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx?.setTransform(-1, 0, 0, 1, width, 0);
  return (video: HTMLVideoElement) => {
    if (!ctx || video.readyState < 2) return;
    ctx.drawImage(video, 0, 0, width, height);
    return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
  };
}

class UnsupportedCrop extends Error {}

function depthQuery({ width, height }: Raster) {
  if (width === depthWidth && height === depthHeight) return "";
  return `?width=${String(width)}&height=${String(height)}`;
}

export async function inferDepth(frame: Raster) {
  const query = depthQuery(frame);
  const result = await fetch(`http://127.0.0.1:8765/depth${query}`, {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Uint8Array(frame.rgba),
    signal: AbortSignal.timeout(5000),
  });
  if (query && [400, 404].includes(result.status)) throw new UnsupportedCrop();
  if (!result.ok) throw new Error("Local depth unavailable");
  return new Float32Array(await result.arrayBuffer());
}

export type InferDepth = (input: Raster) => Promise<DepthFrame["inverse"]>;

async function predict(infer: InferDepth, input: Raster) {
  const inverse = await infer(input);
  if (
    inverse.length !== input.width * input.height ||
    !inverse.every(Number.isFinite)
  )
    throw new Error("Invalid depth response");
  return inverse;
}

async function captureDepth(
  request: InferDepth,
  raster: Raster,
  rejectCrop: () => boolean,
  rect?: PixelRect,
) {
  const input = rect ? cropRaster(raster, rect) : raster;
  try {
    const inverse = await request(input);
    return { input, inverse, rect };
  } catch (error) {
    if (!(error instanceof UnsupportedCrop) || !rejectCrop()) throw error;
    return {
      input: raster,
      inverse: await request(raster),
      rect: undefined,
    };
  }
}

type Capture = Awaited<ReturnType<typeof captureDepth>>;
type Baseline = { data: DepthFrame; depthOf: (value: number) => number };

function restore(sample: Capture, mask: Uint8Array, baseline?: Baseline) {
  const { input, inverse, rect } = sample;
  const data = { ...input, inverse };
  if (rect && baseline) return mergeDepth(baseline.data, rect, data, mask);
  return data;
}

function registeredFrame(frame: HandFrame, camera?: Camera) {
  if (!camera) return frame;
  const hands = frame.hands.map((hand) => ({
    ...hand,
    side: lift(camera, hand).side,
  }));
  return { ...frame, hands };
}

function liftedPose(frame: HandFrame, camera: Camera): Output {
  return {
    camera,
    registered: true,
    t: frame.atMs,
    hands: frame.hands.map((hand) => lift(camera, hand)),
    held: [],
    changes: [],
    calibration: null,
    drift: false,
  };
}

function registrationChanged(previous: Camera, next: Camera) {
  return (
    previous.width !== next.width ||
    previous.height !== next.height ||
    previous.halfFov !== next.halfFov ||
    cameraMoved(previous, next)
  );
}

function pendingChanged(
  token: Submission | undefined,
  camera: Camera,
  raster: Raster,
) {
  if (!token?.camera) return false;
  return (
    registrationChanged(token.camera, camera) ||
    token.raster.width !== raster.width ||
    token.raster.height !== raster.height
  );
}

function mismatched(camera?: Camera, pose?: Output) {
  if (!camera || !pose) return false;
  return !pose.registered || pose.camera !== camera;
}

export function videoObservations(
  infer?: InferDepth,
  debug = false,
  nowMs = () => performance.now(),
  initialMode: RefreshMode = "auto",
  sharedScan?: ReturnType<typeof handScan>,
  environment: DepthEnvironment = immediateEnvironment(),
  report?: Report,
  filtering: () => boolean = () => false,
) {
  const scan = sharedScan ?? handScan();
  let preview = false;
  let refreshes: number[] = [];
  const scheduler = depthScheduler(initialMode);
  const anchors = depthAnchors();
  let baseline: Baseline | undefined;
  const sizes = handSizes();
  let captureId = 0;
  let pending: Submission | undefined;
  let current: Camera | undefined;
  let due = 0;
  let lastResponseMs: number | undefined;
  let raw: (DepthMap & { atMs: number }) | undefined;
  let latest: { cloud: PointCloud; readyAtMs: number } | undefined;
  let unavailable = false;
  let active = true;
  let unaligned = false;
  function reset() {
    environment.reset();
    scheduler.reset();
    anchors.clear();
    baseline = undefined;
    refreshes = [];
    pending = undefined;
    current = undefined;
    latest = undefined;
    lastResponseMs = undefined;
    raw = undefined;
    unaligned = false;
    unavailable = false;
    due = 0;
  }
  function miss() {
    environment.miss();
    baseline = undefined;
    latest = undefined;
  }
  function publish(
    { pose, aligned, capturedAtMs }: DepthPair,
    cloud: PointCloud,
  ) {
    const readyAtMs = nowMs();
    if (!liveDepth(capturedAtMs, readyAtMs)) return;
    anchors.update(pose, aligned, capturedAtMs, readyAtMs);
    latest = { cloud, readyAtMs };
  }
  function fit(
    token: Submission,
    camera: Camera,
    data: DepthFrame,
    pixels: PixelCloud,
    mask: Uint8Array,
  ) {
    const { frame } = token;
    const pose = token.pose ?? liftedPose(frame, camera);
    const aligned = alignDepth(
      pose,
      pixels,
      frame,
      sizes,
      token.pose ? undefined : scan,
    ) as Output;
    environment.submit(
      { ...token, camera, pose, aligned, data, pixels, mask },
      publish,
    );
  }
  function calibrate(
    token: Submission,
    data: DepthFrame,
    mask: Uint8Array,
    rect?: PixelRect,
  ) {
    const { camera } = token;
    if (!camera) return;
    const crop =
      rect && baseline ? { rect, depthOf: baseline.depthOf } : undefined;
    const { bounds, keep } = pointFilter(filtering(), data, mask);
    const pixels = pointCloud(camera, data, mask, crop, bounds, keep);
    if (!pixels?.positionsMm.length) {
      unaligned = true;
      miss();
      return;
    }
    baseline = { data, depthOf: pixels.depthOf };
    unaligned = false;
    fit(token, camera, data, pixels, mask);
  }
  function receive(token: Submission, sample: Capture) {
    const { raster, frame } = token;
    const { width, height } = raster;
    const { rect } = sample;
    unavailable = false;
    const mask = handMask(raster, frame.hands);
    const data = restore(sample, mask, baseline);
    const roi = rect && normalizedRoi(rect, raster);
    const atMs = nowMs();
    lastResponseMs = atMs;
    refreshes = refreshes.filter((t) => atMs - t < 1000);
    refreshes.push(atMs);
    raw = {
      inverse: data.inverse,
      width,
      height,
      roi,
      atMs,
      hz: refreshes.length,
    };
    calibrate(token, data, mask, rect);
  }
  function adaptive(camera?: Camera) {
    return !!camera && !!baseline && environment.learned();
  }
  function plan(raster: Raster, frame: HandFrame, camera?: Camera) {
    scheduler.observe(raster);
    if (pending || nowMs() < due) return;
    return scheduler.next(raster, frame, adaptive(camera));
  }
  function fail(token: Submission) {
    if (token !== pending) return;
    miss();
    if (!debug) raw = undefined;
    unavailable = true;
    due = nowMs() + 3000;
  }
  async function request(
    infer: InferDepth,
    token: Submission,
    rect?: PixelRect,
  ) {
    pending = token;
    lastResponseMs ??= nowMs();
    function valid() {
      return token === pending && liveDepth(token.capturedAtMs, nowMs());
    }
    function rejectCrop() {
      if (!rect || !valid()) return false;
      scheduler.rejectCrop();
      return true;
    }
    function measure(input: Raster) {
      return timeRequest(
        nowMs,
        () => predict(infer, input),
        (time, values) =>
          report?.({
            kind: "depth",
            ...time,
            mode: input === token.raster ? "full" : "crop",
            pointCount: values?.length ?? 0,
          }),
      );
    }
    try {
      const result = await captureDepth(
        measure,
        token.raster,
        rejectCrop,
        rect,
      );
      if (valid()) receive(token, result);
    } catch {
      fail(token);
    } finally {
      if (token === pending) pending = undefined;
    }
  }
  function changed(camera: Camera, raster: Raster) {
    if (environment.changed(camera, raster)) return true;
    if (current && registrationChanged(current, camera)) return true;
    if (!current && pending) return true;
    return pendingChanged(pending, camera, raster);
  }
  function register(camera: Camera | undefined, raster: Raster) {
    if (current && !camera) reset();
    if (camera && changed(camera, raster)) reset();
    current = camera;
  }
  function sample(raster: Raster, hand: TrackedHand, ms: number) {
    if (hand.score < 0.75) return;
    const id = hand.handId ?? hand.side;
    if (!sharedScan) scan.add(id, hand, ms);
    const color = palmColor(raster, hand.image ?? []);
    if (color !== undefined) scan.tint(id, color, hand.playerId);
  }
  function rescan() {
    reset();
    sizes.clear();
    scan.rescan();
  }
  function canCapture(camera?: Camera) {
    return active && (camera !== undefined || preview || debug);
  }
  function observe(raster: Raster, source: HandFrame, camera?: Camera) {
    register(camera, raster);
    const frame = registeredFrame(source, camera);
    if (scan.scanning())
      for (const hand of frame.hands) sample(raster, hand, frame.atMs);
    return frame;
  }
  async function submit(
    raster: Raster,
    source: HandFrame,
    camera?: Camera,
    pose?: Output,
  ) {
    if (mismatched(camera, pose)) return;
    if (infer && !liveDepth(source.atMs, nowMs())) return;
    const frame = observe(raster, source, camera);
    if (!infer || !canCapture(camera)) return;
    const pass = plan(raster, frame, camera);
    if (!pass) return;
    const token = structuredClone({
      captureId: ++captureId,
      capturedAtMs: frame.atMs,
      raster,
      frame,
      camera,
      pose,
    });
    await request(infer, token, pass.rect);
  }
  function setActive(on: boolean) {
    if (on === active) return;
    active = on;
    if (!on) reset();
  }
  function dynamic(now: number) {
    if (latest && liveDepth(latest.readyAtMs, now)) return latest;
  }
  function read(camera: Camera | undefined, now: number) {
    if (!active || !camera || camera !== current) return;
    if (latest && now < latest.readyAtMs) return;
    return dynamic(now)?.cloud ?? environment.background();
  }
  function status(camera: Camera | undefined, now: number) {
    if (unavailable) return "unavailable";
    if (!camera) return "unregistered";
    if (!active || camera !== current) return "waiting";
    return liveStatus(now);
  }
  function liveStatus(now: number) {
    if (lastResponseMs !== undefined && now - lastResponseMs > depthTimeoutMs)
      return "delayed";
    if (dynamic(now)) return "ready";
    return unaligned ? "calibrating" : "waiting";
  }
  function align(output: Output | undefined, now: number) {
    const live = alignDepth(
      output,
      undefined,
      undefined,
      pending ? new Map(sizes) : sizes,
      scan,
    );
    if (!live?.registered || live.camera !== current) return live;
    return anchors.apply(live, now);
  }
  function depth(now: number) {
    if (raw && liveDepth(raw.atMs, now)) return raw;
  }
  function setRefreshMode(next: RefreshMode) {
    if (scheduler.refreshMode() !== next) pending = undefined;
    scheduler.setRefreshMode(next);
    if (next === "full" && raw?.roi) raw = { ...raw, roi: undefined };
  }
  return {
    reset,
    setRefreshMode,
    refreshMode: scheduler.refreshMode,
    submit,
    setActive,
    read,
    status,
    align,
    depth,
    rescan,
    scanning: scan.scanning,
    color: scan.color,
    setPreview(on: boolean) {
      preview = on;
    },
  };
}
