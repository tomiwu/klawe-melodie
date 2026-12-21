import {
  palmColor,
  pointCloud,
  type DepthFrame,
  type PixelRect,
  type PointCloud,
  type Raster,
} from "../world/point-cloud";
import type { Camera } from "../world/camera";
import type { Output } from "../tracking/session";
import { handScan } from "../hands3d/scan";
import { alignDepth, handSizes } from "../world/alignment";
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
import type { HandFrame, TrackedHand } from "./types";

export const depthWidth = 259;
export const depthHeight = 147;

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

function cropRejected(error: unknown) {
  return error instanceof UnsupportedCrop || error instanceof TypeError;
}

async function captureDepth(
  infer: typeof inferDepth,
  raster: Raster,
  rect?: PixelRect,
) {
  const input = rect ? cropRaster(raster, rect) : raster;
  try {
    const inverse = await infer(input);
    return { input, inverse, rect };
  } catch (error) {
    if (!rect || !cropRejected(error)) throw error;
    return { input: raster, inverse: await infer(raster), rect: undefined };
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

export function videoObservations(
  infer?: typeof inferDepth,
  debug = false,
  nowMs = () => performance.now(),
  initialMode: RefreshMode = "auto",
  sharedScan?: ReturnType<typeof handScan>,
) {
  const scan = sharedScan ?? handScan();
  let preview = false;
  let refreshes: number[] = [];
  const environment = environmentCloud();
  const scheduler = depthScheduler(initialMode);
  let supportsCrop = true;
  let baseline: Baseline | undefined;
  const sizes = handSizes();
  let pending: { camera?: Camera } | undefined;
  let current: Camera | undefined;
  let due = 0;
  let raw: (DepthMap & { atMs: number }) | undefined;
  let latest:
    { cloud: PointCloud; frame: HandFrame; readyAtMs: number } | undefined;
  let unavailable = false;
  let active = true;
  let unaligned: Camera | undefined;
  function reset() {
    environment.reset();
    scheduler.reset();
    baseline = undefined;
    refreshes = [];
    pending = undefined;
    current = undefined;
    latest = undefined;
    raw = undefined;
    unaligned = undefined;
    unavailable = false;
    due = 0;
  }
  function miss() {
    environment.miss();
    baseline = undefined;
    latest = undefined;
  }
  function calibrate(
    data: DepthFrame,
    mask: Uint8Array,
    frame: HandFrame,
    camera: Camera,
    rect?: PixelRect,
  ) {
    const crop =
      rect && baseline ? { rect, depthOf: baseline.depthOf } : undefined;
    const pixels = pointCloud(camera, data, mask, crop);
    if (!pixels?.positionsMm.length) {
      unaligned = camera;
      miss();
      return;
    }
    baseline = { data, depthOf: pixels.depthOf };
    const cloud = environment.update(camera, pixels, mask);
    unaligned = undefined;
    latest = { cloud, frame, readyAtMs: nowMs() };
  }
  function receive(
    raster: Raster,
    sample: Capture,
    frame: HandFrame,
    camera?: Camera,
  ) {
    const { width, height } = raster;
    const { input, inverse, rect } = sample;
    unavailable = inverse.length !== input.width * input.height;
    if (unavailable) {
      miss();
      return;
    }
    const mask = handMask(raster, frame.hands);
    const data = restore(sample, mask, baseline);
    const roi = rect && normalizedRoi(rect, raster);
    const atMs = nowMs();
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
    if (camera) calibrate(data, mask, frame, camera, rect);
  }
  function adaptive(camera?: Camera) {
    return !!camera && !!baseline && environment.learned() && supportsCrop;
  }
  function plan(raster: Raster, frame: HandFrame, camera?: Camera) {
    scheduler.observe(raster);
    if (pending || frame.atMs < due) return;
    return scheduler.next(raster, frame, adaptive(camera));
  }
  function accept(sample: Capture, requested?: PixelRect) {
    if (requested && !sample.rect) supportsCrop = false;
    return !sample.rect || scheduler.refreshMode() === "auto";
  }
  function fail(token: { camera?: Camera }, atMs: number) {
    if (token !== pending) return;
    miss();
    unavailable = true;
    due = atMs + 3000;
  }
  async function request(
    infer: typeof inferDepth,
    raster: Raster,
    frame: HandFrame,
    rect?: PixelRect,
    camera?: Camera,
  ) {
    const token = (pending = { camera });
    try {
      const result = await captureDepth(infer, raster, rect);
      if (token === pending && accept(result, rect))
        receive(raster, result, frame, camera);
    } catch {
      fail(token, frame.atMs);
    } finally {
      if (token === pending) pending = undefined;
    }
  }
  function register(camera: Camera | undefined, raster: Raster) {
    if (camera && environment.changed(camera, raster)) reset();
    if (camera && pending?.camera && cameraMoved(pending.camera, camera))
      reset();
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
    sizes.clear();
    scan.rescan();
  }
  function canCapture(camera?: Camera) {
    return active && (camera !== undefined || preview || debug);
  }
  async function submit(raster: Raster, source: HandFrame, camera?: Camera) {
    register(camera, raster);
    const frame = registeredFrame(source, camera);
    if (scan.scanning())
      for (const hand of frame.hands) sample(raster, hand, frame.atMs);
    if (!infer || !canCapture(camera)) return;
    const pass = plan(raster, frame, camera);
    if (pass) await request(infer, raster, frame, pass.rect, camera);
  }
  function setActive(on: boolean) {
    active = on;
    if (on) return;
    pending = undefined;
    refreshes = [];
    raw = undefined;
    latest = undefined;
  }
  function read(camera: Camera | undefined, now: number) {
    if (!active || !camera || camera !== current) return;
    if (!latest) return environment.background();
    const age = now - latest.readyAtMs;
    if (age < 0) return;
    return age <= 3000 ? latest.cloud : environment.background();
  }
  function status(camera: Camera | undefined, now: number) {
    if (read(camera, now)) return "ready";
    if (unavailable) return "unavailable";
    if (!camera) return "unregistered";
    return unaligned === camera ? "calibrating" : "waiting";
  }
  function align(output: Output | undefined, now: number) {
    const cloud = read(output?.camera, now);
    const frame = latest?.frame;
    const age = now - (frame?.atMs ?? -Infinity);
    const fresh = age >= 0 && age <= 500;
    return alignDepth(output, fresh ? cloud : undefined, frame, sizes, scan);
  }
  function depth(now: number) {
    if (raw && now >= raw.atMs && now - raw.atMs <= 1500) return raw;
  }
  function setRefreshMode(next: RefreshMode) {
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
