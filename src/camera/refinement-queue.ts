import type { Measurements, manoProfiles } from "../hands3d/mano-profile";
import { modelRequest, type ModelRequest } from "../hands3d/model-request";
import type { HandMode } from "../play3d/hand-mode";
import type { Report } from "../tracking/telemetry";
import { liveDepth } from "../world/live-depth";
import { cameraMoved } from "../world/environment-cloud";
import type { Camera } from "../world/camera";
import type { PointCloud, Raster } from "../world/point-cloud";
import { frameData, type RefinedFrame } from "../world/refinement";
import type { DepthPair, PublishDepth } from "./depth";
import type { LocalVision } from "./local-vision";

export type Work = ReturnType<typeof frameData> | ModelRequest;
export type WorkerPort = {
  postMessage: (frame: Work) => void;
  terminate: () => void;
  onmessage:
    ((event: MessageEvent<RefinedFrame | Measurements>) => void) | null;
  onerror: Worker["onerror"];
};

export type ProfileStore = ReturnType<typeof manoProfiles>;

const idleProfiles: ProfileStore = {
  update: () => false,
  read: () => undefined,
  clear: () => undefined,
};

type Job = { pair: DepthPair; publish: PublishDepth; start: number };

function worker() {
  return new Worker(new URL("./refinement-worker.ts", import.meta.url), {
    type: "module",
  });
}

function unmirror({ width, height, rgba }: Raster) {
  const source = new Uint32Array(rgba.buffer, rgba.byteOffset, width * height);
  const pixels = new Uint32Array(source.length);
  for (let i = 0; i < pixels.length; i++)
    pixels[i] = Number(source[i + width - 1 - 2 * (i % width)]);
  return { width, height, rgba: new Uint8ClampedArray(pixels.buffer) };
}

export function refinementQueue(
  vision: Pick<LocalVision, "refine" | "status">,
  create: () => WorkerPort = worker,
  telemetry?: { report: Report; handMode: () => HandMode },
  now = () => performance.now(),
  initial: ProfileStore = idleProfiles,
) {
  let profiles = initial;
  const waiting: Job[] = [];
  let generation = 0;
  let scene = 0;
  let hand = 0;
  let model = 0;
  let port: WorkerPort | undefined;
  let pending: Job | undefined;
  let measuring: number | undefined;
  let latest: (RefinedFrame & { scene: PointCloud }) | undefined;
  let background: PointCloud | undefined;
  let origin: { camera: Camera; width: number; height: number } | undefined;

  function miss() {
    pending = latest = undefined;
    waiting.length = 0;
  }
  function reset() {
    miss();
    generation++;
    measuring = undefined;
    port?.terminate();
    port = background = origin = undefined;
    scene = hand = model = 0;
    profiles.clear();
  }
  function changed(camera: Camera, size: Pick<Raster, "width" | "height">) {
    if (!origin) return false;
    return (
      cameraMoved(origin.camera, camera) ||
      origin.width !== size.width ||
      origin.height !== size.height
    );
  }
  function offer(pair: DepthPair, patches: RefinedFrame["hands"]) {
    if (measuring !== undefined) return;
    if (vision.status("wilor") !== "active") return;
    if (!patches.some((patch) => patch.rgb.length)) return;
    if (!pair.aligned.hands.some((h) => h.cloudAnchored)) return;
    const epoch = generation;
    const raster = pair.camera.mirrored ? unmirror(pair.raster) : pair.raster;
    vision.refine(raster, pair.capturedAtMs, (result) => {
      if (generation !== epoch || !port) return;
      measuring = pair.captureId;
      port.postMessage(modelRequest(pair, patches, result));
    });
  }
  function matches(data: RefinedFrame, pair: DepthPair) {
    return (
      data.captureId === pair.captureId &&
      data.capturedAtMs === pair.capturedAtMs
    );
  }
  function measured(data: Measurements) {
    if (data.captureId !== measuring) return;
    measuring = undefined;
    if (vision.status("wilor") === "active" && profiles.update(data)) model++;
  }
  function receive({ data }: MessageEvent<RefinedFrame | Measurements>) {
    if ("samples" in data) {
      measured(data);
      return;
    }
    if (!pending || !matches(data, pending.pair)) return;
    const { pair, publish, start } = pending;
    latest = {
      ...data,
      scene: { ...data.scene, heightAt: pair.pixels.heightAt },
    };
    if (data.background)
      background = { ...data.background, heightAt: () => undefined };
    scene++;
    if (data.hands.some((h) => h.rgb.length)) hand++;
    pending = undefined;
    publish(pair, latest.scene);
    telemetry?.report({
      kind: "refinement",
      ms: now() - start,
      handMode: telemetry.handMode(),
    });
    advance();
    offer(pair, data.hands);
  }
  function advance() {
    if (pending) return;
    pending = waiting.shift();
    if (!pending) return;
    port ??= create();
    port.onmessage = receive;
    port.onerror = reset;
    port.postMessage(frameData(pending.pair));
  }
  function submit(pair: DepthPair, publish: PublishDepth) {
    origin ??= {
      camera: pair.camera,
      width: pair.raster.width,
      height: pair.raster.height,
    };
    if (waiting.length >= 3) waiting.shift();
    waiting.push({ pair, publish, start: now() });
    advance();
  }
  function read(now: number) {
    return latest && liveDepth(latest.capturedAtMs, now) ? latest : undefined;
  }
  function attach(next: ProfileStore) {
    profiles.clear();
    profiles = next;
  }
  return {
    profiles: {
      read: (hand: Parameters<ProfileStore["read"]>[0]) => profiles.read(hand),
    },
    attach,
    submit,
    reset,
    miss,
    read,
    epoch: () => generation,
    changed,
    progress: () => ({
      scene,
      hand,
      model,
      buffered: waiting.length + Number(!!pending),
    }),
    background: () => background,
    learned: () => !!latest?.learned,
  };
}
