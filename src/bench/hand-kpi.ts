import type { Entry, Session } from "../tracking/session";
import type { RequestTime } from "../tracking/telemetry";
import {
  cameraTiming,
  midiTiming,
  observations,
  poseMetrics,
  renderTiming,
  sourceMetrics,
} from "./latency.ts";
import { measuredFrames, motion } from "./motion.ts";
import { latency, percentage } from "./statistics.ts";
import { midiErrors } from "./strikes.ts";

type Camera = Extract<Entry, { kind: "camera" }>;
type Render = Extract<Entry, { kind: "render" }>;

function counts(values: string[]) {
  const totals = new Map<string, number>();
  for (const key of values) totals.set(key, (totals.get(key) ?? 0) + 1);
  return Object.fromEntries(totals);
}

function cameraMetrics(session: Session, frames: Camera[]) {
  const coverage = (min: number) =>
    percentage(
      frames.filter((e) => e.frame.hands.length >= min).length,
      frames.length,
    );
  return {
    n: frames.length,
    ...cameraTiming(session, frames),
    frameRates: counts(
      frames
        .filter((e) => e.frameRate !== undefined)
        .map((e) => String(e.frameRate)),
    ),
    delegates: counts(
      frames.map((e) => e.delegate).filter((v) => v !== undefined),
    ),
    timestampSources: counts(
      frames.map((e) => e.timestampSource).filter((v) => v !== undefined),
    ),
    oneOrMorePct: coverage(1),
    twoOrMorePct: coverage(2),
  };
}

function reason(frame: Render) {
  if (frame.visibilityReason) return frame.visibilityReason;
  const visible =
    frame.poses?.some((pose) => pose.visible) ?? frame.pads.length > 0;
  return visible ? "visible" : "unknown";
}

function visibility(frames: Render[]) {
  return percentage(
    frames.filter((e) => reason(e) === "visible").length,
    frames.length,
  );
}

function renderMetrics(session: Session, frames: Render[]) {
  const tracked = frames.filter((e) => e.trackedInZone);
  return {
    n: frames.length,
    ...renderTiming(session, frames),
    visiblePct: visibility(frames),
    trackedInZone: tracked.length,
    visibleInZonePct: visibility(tracked),
    reasons: counts(frames.map(reason)),
  };
}

function requests(samples: RequestTime[]) {
  return {
    ms: latency(samples.map((e) => e.ms)),
    ok: samples.filter((e) => e.status === "ok").length,
    errors: samples.filter((e) => e.status === "error").length,
    timeouts: samples.filter((e) => e.status === "timeout").length,
  };
}

function services(entries: Entry[]) {
  const depth = entries.filter((e) => e.kind === "depth");
  const wilor = entries.filter((e) => e.kind === "wilor");
  const refinement = entries.filter((e) => e.kind === "refinement");
  return {
    depth: {
      ...requests(depth),
      modes: counts(depth.map((e) => e.mode)),
      pointCount: depth.reduce((n, e) => n + e.pointCount, 0),
    },
    wilor: {
      ...requests(wilor),
      handsReturned: wilor.reduce((n, e) => n + e.handsReturned, 0),
      withMesh: wilor.filter((e) => e.hasMesh).length,
    },
    refinement: {
      ms: latency(refinement.map((e) => e.ms)),
      modes: counts(refinement.map((e) => e.handMode)),
    },
  };
}

export function handKpi(session: Session) {
  const { entries } = session;
  const { cameras, poses, measured } = observations(entries);
  const frames = measuredFrames({ ...session, entries: measured });
  const renders = entries.filter((e) => e.kind === "render");
  return {
    source: sourceMetrics(entries),
    camera: cameraMetrics(session, cameras),
    pose: poseMetrics(session, poses, renders),
    render: renderMetrics(session, renders),
    ...services(entries),
    motion: motion(frames),
    midi: { ...midiErrors(entries, frames), ...midiTiming(entries) },
  };
}

export type HandKpi = ReturnType<typeof handKpi>;
