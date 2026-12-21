import type { Entry, Session } from "../tracking/session";
import { fps, latency, percentiles } from "./statistics.ts";

type Camera = Extract<Entry, { kind: "camera" }>;
type Render = Extract<Entry, { kind: "render" }>;
type Output = Extract<Entry, { kind: "output" }>;
type Pose = { camera: Camera; output: Output };

function observationKey(camera: Camera) {
  if (camera.captureId !== undefined) return `id:${String(camera.captureId)}`;
  if (camera.presentedFrames !== undefined)
    return `frame:${String(camera.presentedFrames)}`;
  return `time:${String(camera.frame.atMs)}`;
}

function firstOutputs(entries: Entry[]) {
  const byId = new Map<number, Output>();
  for (const entry of entries) {
    if (entry.kind !== "output") continue;
    const id = entry.value.captureId;
    if (id !== undefined && !byId.has(id)) byId.set(id, entry);
  }
  return byId;
}

function legacyOutput(next: Entry | undefined) {
  if (next?.kind === "output" && next.value.captureId === undefined)
    return next;
}

function paired(
  camera: Camera,
  next: Entry | undefined,
  byId: Map<number, Output>,
) {
  if (camera.captureId === undefined) return legacyOutput(next);
  const output = byId.get(camera.captureId);
  if (output && output.seq > camera.seq) return output;
}

function fresh(output: Output) {
  return output.value.hands.some(
    (h) => h.state === "tracked" && h.joints.length === 21,
  );
}

export function observations(entries: Entry[]) {
  const byId = firstOutputs(entries);
  const seen = new Set<string>();
  const cameras: Camera[] = [];
  const poses: Pose[] = [];
  const measured: Entry[] = [];
  entries.forEach((entry, index) => {
    if (entry.kind === "reset") measured.push(entry);
    if (entry.kind !== "camera") return;
    const key = observationKey(entry);
    if (seen.has(key)) return;
    seen.add(key);
    cameras.push(entry);
    measured.push(entry);
    const output = paired(entry, entries[index + 1], byId);
    if (!output) return;
    measured.push(output);
    if (fresh(output)) poses.push({ camera: entry, output });
  });
  return { cameras, poses, measured: cameras.length ? measured : entries };
}

function rate(session: Session, times: number[]) {
  const span = Number(session.sessionEndMs) - Number(session.sessionStartMs);
  if (!times.length) return null;
  return span > 0 ? (1000 * times.length) / span : fps(times);
}

export function sourceMetrics(entries: Entry[]) {
  const frames = entries.filter((e) => e.kind === "videoFrame");
  const first = frames.at(0);
  const last = frames.at(-1);
  if (!first || !last) return { n: 0, fps: null };
  const seconds = last.mediaTime - first.mediaTime;
  const delta = last.presentedFrames - first.presentedFrames;
  return {
    n: frames.length,
    fps: seconds > 0 && delta > 0 ? delta / seconds : null,
  };
}

function captured(camera: Camera) {
  return camera.timestampSource === undefined
    ? !camera.estimatedTime
    : camera.timestampSource === "capture";
}

function receipt(camera: Camera) {
  return camera.mainReceiveMs ?? camera.receivedMs;
}

export function cameraTiming(session: Session, cameras: Camera[]) {
  const captures = cameras.filter(captured);
  const stage = (read: (camera: Camera) => number | undefined) =>
    latency(cameras.map((camera) => Number(read(camera))));
  return {
    fps: rate(session, cameras.map(receipt)),
    frameAcquireMs: stage((e) => e.frameAcquireMs),
    captureToStartMs: stage(
      (e) => Number(e.workerStartMs ?? e.inferenceMs) - e.frame.atMs,
    ),
    queueMs: stage((e) => Number(e.workerStartMs) - Number(e.workerEnqueueMs)),
    detectMs: stage((e) => e.detectMs),
    rasterMs: stage((e) => e.rasterMs),
    opticalFlowMs: stage((e) => e.opticalFlowMs),
    silhouetteMs: stage((e) => e.silhouetteMs),
    cueMs: stage((e) => e.cueMs),
    workerMs: stage((e) => Number(e.workerPublishMs) - Number(e.workerStartMs)),
    transferMs: stage(
      (e) => Number(e.mainReceiveMs) - Number(e.workerPublishMs),
    ),
    arrivalMs: stage((e) => receipt(e) - e.frame.atMs),
    captureToPublishMs: latency(
      captures.map((e) => (e.workerPublishMs ?? receipt(e)) - e.frame.atMs),
    ),
  };
}

function firstSubmissions(renders: Render[]) {
  const byId = new Map<number, number>();
  for (const { poseCaptureId, renderSubmitMs } of renders) {
    if (poseCaptureId === undefined || renderSubmitMs === undefined) continue;
    if (!byId.has(poseCaptureId)) byId.set(poseCaptureId, renderSubmitMs);
  }
  return byId;
}

export function poseMetrics(
  session: Session,
  poses: Pose[],
  renders: Render[],
) {
  const submits = firstSubmissions(renders);
  const submitted = ({ camera }: Pose) =>
    Number(submits.get(Number(camera.captureId)));
  const captures = poses.filter(({ camera }) => captured(camera));
  return {
    n: poses.length,
    fps: rate(
      session,
      poses.map(({ output }) => output.receivedMs),
    ),
    captureToPoseMs: latency(
      captures.map(
        ({ camera, output }) => output.receivedMs - camera.frame.atMs,
      ),
    ),
    poseToSubmitMs: latency(
      poses.map((pose) => submitted(pose) - pose.output.receivedMs),
    ),
    sampleToSubmitMs: latency(
      poses.map((pose) => submitted(pose) - pose.camera.frame.atMs),
    ),
    captureToSubmitMs: latency(
      captures.map((pose) => submitted(pose) - pose.camera.frame.atMs),
    ),
  };
}

export function renderTiming(session: Session, renders: Render[]) {
  const submitted = renders.filter((e) => Number.isFinite(e.renderSubmitMs));
  const mesh = renders.filter((e) => Number(e.meshUpdateMs) >= 0);
  const gpu = renders.filter((e) => e.gpuDisjoint !== undefined);
  const times = submitted.length
    ? submitted.map((e) => Number(e.renderSubmitMs))
    : renders.map((e) => e.t);
  return {
    fps: rate(session, times),
    submissions: submitted.length,
    meshUpdateFps: rate(
      session,
      mesh.map((e) => e.t),
    ),
    rootSolveMs: latency(renders.map((e) => Number(e.rootSolveMs))),
    ikMs: latency(renders.map((e) => Number(e.ikMs))),
    predictionHorizonMs: latency(
      renders.map((e) => Number(e.predictionHorizonMs)),
    ),
    meshUpdateMs: latency(mesh.map((e) => Number(e.meshUpdateMs))),
    frameToSubmitMs: latency(
      submitted.map((e) => Number(e.renderSubmitMs) - e.t),
    ),
    gpuFrameMs: latency(
      renders.filter((e) => !e.gpuDisjoint).map((e) => Number(e.gpuFrameMs)),
    ),
    gpuQueries: gpu.length,
    gpuDisjointCount: gpu.length
      ? gpu.filter((e) => e.gpuDisjoint).length
      : null,
  };
}

export function midiTiming(entries: Entry[]) {
  const notes = entries.filter((e) => e.kind === "midi");
  const updates = notes
    .map((e) => Number(e.keyStateUpdatedMs) - Number(e.midiDispatchMs))
    .filter((ms) => ms >= 0);
  return {
    dispatchToKeyMs: { ...latency(updates), p95: percentiles(updates)(95) },
    assignmentMs: latency(
      notes.map(
        (e) => Number(e.assignmentCompletedMs) - Number(e.keyStateUpdatedMs),
      ),
    ),
  };
}
