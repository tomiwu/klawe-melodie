import type { RawResult } from "./landmarks";

export interface FrameStamp {
  captureId: number;
  t: number;
  sourceTimestampMs: number;
  timestampSource: "capture" | "presentation" | "callback";
  presentedFrames?: number;
}

export interface TrackingResult extends FrameStamp {
  raw: RawResult;
  frameAcquireMs: number;
  workerEnqueueMs: number;
  workerStartMs: number;
  workerPublishMs: number;
  mainReceiveMs: number;
  delegate: "GPU" | "CPU";
  detectMs: number;
  inferenceSize: [number, number];
}

export interface OpenRequest {
  kind: "open";
  baseUrl: string;
  timeOrigin: number;
}

export interface FrameRequest {
  kind: "frame";
  image: VideoFrame | ImageBitmap;
  stamp: FrameStamp;
  frameAcquireMs: number;
  workerEnqueueMs: number;
}

export type TrackingRequest = FrameRequest | { kind: "close" };

export type TrackingReply =
  | { kind: "ready" }
  | { kind: "failed" }
  | { kind: "closed" }
  | { kind: "result"; result: Omit<TrackingResult, "mainReceiveMs"> };
