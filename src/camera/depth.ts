import {
  palmColor,
  pointCloud,
  type PointCloud,
  type Raster,
} from "../world/point-cloud";
import type { Camera } from "../world/camera";
import { lift } from "../world/lift";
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
  let busy = false;
  let due = 0;
  let raw: (DepthMap & { atMs: number }) | undefined;
  let latest:
    | { cloud: PointCloud; frame: HandFrame; camera: Camera; readyAtMs: number }
    | undefined;
  let unavailable = false;
  let active = true;
  let unaligned: Camera | undefined;
  function calibrate(
    raster: Raster,
    inverse: Float32Array,
    frame: HandFrame,
    camera: Camera,
  ) {
    const cloud = pointCloud(camera, { ...raster, inverse });
    if (!cloud?.positionsMm.length) {
      unaligned = camera;
      return;
    }
    unaligned = undefined;
    latest = { cloud, frame, camera, readyAtMs: nowMs() };
  }
  async function submit(raster: Raster, source: HandFrame, camera?: Camera) {
    const frame = registeredFrame(source, camera);
    for (const hand of frame.hands) {
      const color = palmColor(raster, hand.image ?? []);
      if (color !== undefined) colors.set(hand.side, color);
    }
    if (!infer || !active || busy || frame.atMs < due) return;
    if (!camera && !debug) return;
    busy = true;
    due = frame.atMs + 180;
    try {
      const inverse = await infer(raster);
      const { width, height } = raster;
      unavailable = inverse.length !== width * height;
      if (unavailable) return;
      if (debug) raw = { inverse, width, height, atMs: nowMs() };
      if (camera) calibrate(raster, inverse, frame, camera);
    } catch {
      unavailable = true;
      due = frame.atMs + 3000;
    } finally {
      busy = false;
    }
  }
  function setActive(on: boolean) {
    active = on;
    if (on) return;
    raw = undefined;
    latest = undefined;
  }
  function read(camera: Camera | undefined, now: number) {
    if (!active || !latest || camera !== latest.camera) return;
    const age = now - latest.readyAtMs;
    if (age >= 0 && age <= 3000) return latest.cloud;
  }
  function status(camera: Camera | undefined, now: number) {
    if (read(camera, now)) return "ready";
    if (unavailable) return "unavailable";
    if (!camera) return "unregistered";
    return unaligned === camera ? "calibrating" : "waiting";
  }
  function reference(now: number) {
    if (latest && now - latest.frame.atMs > 150) return latest.frame;
  }
  function depth(now: number) {
    if (raw && now >= raw.atMs && now - raw.atMs <= 1500) return raw;
  }
  return {
    submit,
    setActive,
    read,
    status,
    reference,
    depth,
    color: (side: Side) => colors.get(side),
  };
}
