import type { Detection } from "../camera/detect";
import type { RawResult } from "../camera/landmarks";
import type { Homography } from "../camera/homography";
import type { Pose } from "../hands3d/retarget";
import { handScan, type Proportions } from "../hands3d/scan.ts";
import type { NoteEvent } from "../input/bus";
import type { parseMessage } from "../midi/parse";
import type { Calibration } from "../camera/mapping";
import type { HandFrame, HandIdentity, Joint, Side } from "../camera/types";
import type { RecordedEvent } from "../midi/recording";
import type { Refinement } from "./refinement";
import type { Camera } from "../world/camera";
import type { Offset } from "../world/tags";
import type { Tag } from "../camera/aruco";
import type { Controls } from "./display";
import type { SyncSummary } from "./sync";
import type { Telemetry, VisibilityReason } from "./telemetry";

export type Id = { side: Side; finger: 1 | 2 | 3 | 4 | 5 };
export type Tip = Id & { measured: Joint; under: number | null };
export type Hand = HandIdentity & {
  profile?: Proportions;
  cloudAnchored?: boolean;
  depthWrist?: Joint;
  seenMs?: number;
  state: "tracked" | "stale" | "lost";
  scale: number;
  joints: Joint[];
  tips: Tip[];
};
type Choice = Id & { distanceW: number; score: number };
export type Decision = {
  velocity?: number;
  onSeq: number;
  pitch: number;
  frameMs: number | null;
  ranked: Choice[];
  chosen: Id | null;
  reason: string;
  margin: number | null;
  contact: Joint | null;
};
export type Output = {
  scanning?: boolean;
  tags?: Tag[];
  tagSize?: number;
  tagOffset?: Offset;
  poseSource?: "aruco" | "stickers";
  camera?: Camera;
  registered?: boolean;
  reprojection?: { px: number; mm: number } | null;
  t: number;
  hands: Hand[];
  held: Decision[];
  changes: Decision[];
  calibration: Calibration | null;
  transform?: Homography;
  lowAnchor?: Calibration["low"] | null;
  refinement?: Refinement;
  nextAnchor?: number | null;
  drift: boolean;
};
export type Input =
  | { kind: "reset"; t: number }
  | { kind: "resetOffset"; t: number }
  | {
      kind: "camera";
      frame: HandFrame;
      imageSize?: [number, number];
      estimatedTime: boolean;
      raw?: RawResult;
      inferenceMs?: number;
      detectMs?: number;
      presentedFrames?: number;
    }
  | {
      kind: "keyboard";
      t: number;
      result: Detection;
      mirrored?: boolean;
      imageSize?: [number, number];
      tagSize?: number;
      blocked?: boolean;
    }
  | {
      kind: "midi";
      event: RecordedEvent;
      message?: ReturnType<typeof parseMessage>;
    };
export type Sample =
  | Input
  | Telemetry
  | { kind: "controls"; value: Controls }
  | { kind: "midiRaw"; event: RecordedEvent }
  | {
      kind: "videoFrame";
      t: number;
      mediaTime: number;
      presentedFrames: number;
      presentationMs: number;
      estimatedTime: boolean;
    }
  | {
      kind: "secondaryVideoFrame";
      t: number;
      mediaTime: number;
      presentedFrames: number;
      presentationMs: number;
      estimatedTime: boolean;
    }
  | { kind: "sound"; t: number; source: "bus"; event: NoteEvent }
  | {
      kind: "sound";
      t: number;
      source: "midi" | "synth";
      data: readonly number[];
      message: ReturnType<typeof parseMessage>;
    }
  | { kind: "calibration"; t: number; value: Calibration | null }
  | { kind: "output"; value: Output }
  | {
      kind: "render";
      t: number;
      visibilityReason?: VisibilityReason;
      trackedInZone?: boolean;
      pads: (Id & Joint & { unreachable?: boolean })[];
      poses?: Pose[];
    }
  | { kind: "label"; onSeq: number; actual: Id | null }
  | { kind: "mark"; t: number; text: string; onSeq?: number };
export type Entry = { seq: number; receivedMs: number } & Sample;
export type Session = {
  tagOffset?: Offset;
  controls?: Controls;
  version: 1 | 2;
  sessionStartMs?: number;
  sessionEndMs?: number;
  videoStartMs?: number;
  videoMimeType?: string;
  videoStartedEventMs?: number;
  videoFirstDataMs?: number;
  videoFirstTimecode?: number;
  videoStopMs?: number;
  secondaryVideoStartMs?: number;
  secondaryVideoMimeType?: string;
  secondaryVideoStartedEventMs?: number;
  secondaryVideoFirstDataMs?: number;
  secondaryVideoFirstTimecode?: number;
  secondaryVideoStopMs?: number;
  secondaryCameraLabel?: string;
  syncSummary?: SyncSummary;
  build: string;
  model: string;
  mirrored: boolean;
  imageSize: [number, number];
  offsetMs: number;
  entries: Entry[];
};

export function alignment({
  mirrored,
  offsetMs,
  imageSize,
  tagOffset,
}: Session) {
  return { mirrored, offsetMs, imageSize, tagOffset, anatomy: handScan() };
}

export function recorder(
  meta: Omit<Session, "version" | "entries">,
  now: () => number,
) {
  const empty = (): Session => ({ ...meta, version: 2, entries: [] });
  let session = empty();
  let origin = 0;
  let active = false;
  let seq = 0;
  const time = (stamp = now()) => stamp - origin;
  return {
    time,
    start() {
      origin = now();
      seq = 0;
      session = empty();
      session.sessionStartMs = origin;
      active = true;
    },
    stop() {
      if (active) session.sessionEndMs = now();
      active = false;
    },
    active: () => active,
    session: () => session,
    add(sample: Sample): Entry {
      const entry = { ...sample, seq: ++seq, receivedMs: time() };
      if (active) session.entries.push(entry);
      return entry;
    },
  };
}

function ordered(entry: Entry, index: number, entries: Entry[]) {
  return (
    entry.seq === index + 1 &&
    entry.receivedMs >= (entries[index - 1]?.receivedMs ?? 0)
  );
}

export function readSession(text: string): Session {
  const session = JSON.parse(text) as Partial<Session>;
  if (
    (session.version !== 1 && session.version !== 2) ||
    !Array.isArray(session.entries) ||
    !session.entries.every(ordered)
  )
    throw new Error("Invalid session");
  return session as Session;
}
