import type { HandMode } from "../play3d/hand-mode";
import { playingZone } from "../world/playing-zone";
import type { Hand } from "./session";

export type RequestTime = { ms: number; status: "ok" | "error" | "timeout" };

export type CameraTiming = {
  captureId?: number;
  sourceTimestampMs?: number;
  timestampSource?: "capture" | "presentation" | "callback";
  presentedFrames?: number;
  frameRate?: number;
  frameAcquireMs?: number;
  workerEnqueueMs?: number;
  workerStartMs?: number;
  delegate?: "GPU" | "CPU";
  inferenceMs?: number;
  detectMs?: number;
  inferenceSize?: [number, number];
  rasterMs?: number;
  opticalFlowMs?: number;
  silhouetteMs?: number;
  cueMs?: number;
  workerPublishMs?: number;
  mainReceiveMs?: number;
};

export type RenderTiming = {
  poseCaptureId?: number;
  predictionHorizonMs?: number;
  rootSolveMs?: number;
  ikMs?: number;
  meshUpdateMs?: number;
  renderSubmitMs?: number;
  gpuFrameMs?: number;
  gpuDisjoint?: boolean;
  profileVersion?: string | number;
  trackId?: string | number;
  visibilityReason?: VisibilityReason;
};

export type MidiTiming = {
  midiDispatchMs?: number;
  keyStateUpdatedMs?: number;
  assignmentCompletedMs?: number;
};

export type Telemetry =
  | (RequestTime & {
      kind: "depth";
      mode: "full" | "crop";
      pointCount: number;
    })
  | (RequestTime & {
      kind: "wilor";
      handsReturned: number;
      hasMesh: boolean;
    })
  | { kind: "refinement"; ms: number; handMode: HandMode };

export type Report = (sample: Telemetry) => void;

export async function timeRequest<T>(
  now: () => number,
  run: () => Promise<T>,
  report?: (time: RequestTime, value?: T) => void,
) {
  const start = now();
  let value: T | undefined;
  let status: RequestTime["status"] = "error";
  try {
    value = await run();
    if (value !== undefined) status = "ok";
    return value;
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError")
      status = "timeout";
    throw error;
  } finally {
    report?.({ ms: now() - start, status }, value);
  }
}

function missing(hands: Hand[], depthReady: boolean) {
  if (!hands.length) return "no-hands";
  const tracked = hands.filter((hand) => hand.state === "tracked");
  if (!tracked.length) return "stale";
  if (tracked.some((hand) => hand.joints.length === 21)) return "zone-out";
  return depthReady ? "incomplete" : "no-depth";
}

function hidden(hands: Hand[], trackedInZone: boolean, depthReady: boolean) {
  if (!trackedInZone) return missing(hands, depthReady);
  return depthReady ? "hidden" : "no-depth";
}

export function renderVisibility(
  poses: readonly { visible: boolean }[],
  hands: Hand[] = [],
  enabled = true,
  depthReady = true,
) {
  const trackedInZone = playingZone(new Map(), hands, 0).size > 0;
  const visibilityReason = !enabled
    ? "hidden"
    : poses.some((pose) => pose.visible)
      ? "visible"
      : hidden(hands, trackedInZone, depthReady);
  return { trackedInZone, visibilityReason } as const;
}

export type VisibilityReason =
  ReturnType<typeof renderVisibility>["visibilityReason"] | "disabled";
