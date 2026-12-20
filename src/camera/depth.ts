import {
  palmColor,
  pointCloud,
  type PointCloud,
  type Raster,
} from "../world/point-cloud";
import type { Camera } from "../world/camera";
import type { Output } from "../tracking/session";
import { alignDepth, handSizes } from "../world/alignment";
import { cameraMoved, environmentCloud } from "../world/environment-cloud";
import { lift } from "../world/lift";
import { handMask } from "./hand-mask";
import type { HandFrame, Side } from "./types";

export const depthWidth = 259;
export const depthHeight = 147;

export type DepthMap = {
  width: number;
  height: number;
  inverse: Float32Array | Uint8Array;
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

export async function inferDepth(frame: Raster) {
  const result = await fetch("http://127.0.0.1:8765/depth", {
    method: "POST",
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    headers: { "Content-Type": "application/octet-stream" },
    body: new Uint8Array(frame.rgba),
    signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) throw new Error("Local depth unavailable");
  return new Float32Array(await result.arrayBuffer());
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
) {
  const colors = new Map<Side, number>();
  const environment = environmentCloud();
  let sizes = handSizes();
  let pending: { camera?: Camera } | undefined;
  let current: Camera | undefined;
  let due = 0;
  let raw: (DepthMap & { atMs: number }) | undefined;
  let latest:
    { cloud: PointCloud; frame: HandFrame; readyAtMs: number } | undefined;
  let unavailable = false;
  let unaligned: Camera | undefined;
  function reset() {
    environment.reset();
    sizes = handSizes();
    colors.clear();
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
    latest = undefined;
  }
  function calibrate(
    raster: Raster,
    inverse: Float32Array,
    frame: HandFrame,
    camera: Camera,
  ) {
    const mask = handMask(raster, frame.hands);
    const pixels = pointCloud(camera, { ...raster, inverse }, mask);
    if (!pixels?.positionsMm.length) {
      unaligned = camera;
      miss();
      return;
    }
    const cloud = environment.update(camera, pixels, mask);
    unaligned = undefined;
    latest = { cloud, frame, readyAtMs: nowMs() };
  }
  function receive(
    raster: Raster,
    inverse: Float32Array,
    frame: HandFrame,
    camera?: Camera,
  ) {
    const { width, height } = raster;
    unavailable = inverse.length !== width * height;
    if (unavailable) {
      miss();
      return;
    }
    if (debug) raw = { inverse, width, height, atMs: nowMs() };
    if (camera) calibrate(raster, inverse, frame, camera);
  }
  async function request(raster: Raster, frame: HandFrame, camera?: Camera) {
    if (!infer || pending || frame.atMs < due) return;
    const token = (pending = { camera });
    due = frame.atMs + 180;
    try {
      const inverse = await infer(raster);
      if (token === pending) receive(raster, inverse, frame, camera);
    } catch {
      if (token !== pending) return;
      miss();
      unavailable = true;
      due = frame.atMs + 3000;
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
  async function submit(raster: Raster, source: HandFrame, camera?: Camera) {
    register(camera, raster);
    const frame = registeredFrame(source, camera);
    for (const hand of frame.hands) {
      const color = palmColor(raster, hand.image ?? []);
      if (color !== undefined) colors.set(hand.side, color);
    }
    if (camera || debug) await request(raster, frame, camera);
  }
  function read(camera: Camera | undefined, now: number) {
    if (!camera || camera !== current) return;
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
    return alignDepth(output, fresh ? cloud : undefined, frame, sizes);
  }
  function depth(now: number) {
    if (raw && now >= raw.atMs && now - raw.atMs <= 1500) return raw;
  }
  return {
    reset,
    submit,
    read,
    status,
    align,
    depth,
    color: (side: Side) => colors.get(side),
  };
}
