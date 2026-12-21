import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";
import { run } from "../../scripts/bench-hands";
import {
  recorder,
  readSession,
  type Hand,
  type Output,
  type Sample,
} from "../tracking/session";
import { keyAt, pitchMm, toStage } from "../world/keys";
import { handKpi } from "./hand-kpi";
import { motion } from "./motion";
import { table } from "./table";

const center = toStage({ x: keyAt(60).x, y: 0, z: -68.4 });

function hand(xMm = 0): Hand {
  const joint = { ...center, x: center.x + xMm / pitchMm };
  return {
    side: "R",
    state: "tracked",
    scale: 1,
    joints: Array.from({ length: 21 }, () => joint),
    tips: [{ side: "R", finger: 1, measured: joint, under: 60 }],
  };
}

function output(t: number, ...hands: Hand[]): Output {
  return { t, hands, changes: [], held: [], calibration: null, drift: false };
}

function setup() {
  let now = 0;
  const log = recorder(
    {
      build: "test",
      model: "test",
      mirrored: false,
      imageSize: [1, 1],
      offsetMs: 10,
    },
    () => now,
  );
  log.start();
  function observe(atMs: number, x: number) {
    now = atMs + 20;
    log.add({
      kind: "camera",
      frame: { atMs, hands: [{ side: "R", score: 1, tips: [] }] },
      estimatedTime: false,
      inferenceMs: atMs + 4,
      detectMs: 10,
    });
    log.add({ kind: "output", value: output(now, hand(x)) });
  }
  return {
    log,
    observe,
    record(t: number, sample: Sample) {
      now = t;
      log.add(sample);
    },
    read: () => readSession(JSON.stringify(log.session())),
  };
}

it("measures camera samples once and keeps missing version 2 data distinct from zero", () => {
  const { log, observe, read } = setup();
  observe(0, 0);
  log.add({ kind: "output", value: output(25, hand(100)) });
  observe(40, 2);
  log.add({ kind: "render", t: 60, pads: [] });
  log.add({
    kind: "render",
    t: 80,
    pads: [{ side: "R", finger: 1, ...center }],
  });
  const data = handKpi(read());
  expect(data.camera).toMatchObject({
    fps: 25,
    oneOrMorePct: 100,
    twoOrMorePct: 0,
    detectMs: { p50: 10 },
    captureToStartMs: { p90: 4 },
    arrivalMs: { p99: 20 },
  });
  expect(data.pose).toMatchObject({
    n: 2,
    fps: 25,
    captureToPoseMs: { n: 2, p50: 20 },
    captureToSubmitMs: { n: 0, p50: null },
  });
  expect(data.render).toMatchObject({
    fps: 50,
    visiblePct: 50,
    visibleInZonePct: null,
    reasons: { unknown: 1, visible: 1 },
  });
  expect(data.motion.wrist.rmsMm).toBeCloseTo(2);
  expect(data.motion.landmarks.p95Mm).toBeCloseTo(2);
  expect(data.depth.ms.p50).toBeNull();
  expect(table(data)).toContain("Depth: N/A");
});

it("separates media cadence, unique observations, fresh poses, mesh updates and submissions", () => {
  const ctx = setup();
  const { log, read } = ctx;
  const record = (...args: Parameters<typeof ctx.record>) => {
    ctx.record(...args);
  };
  const video = {
    kind: "videoFrame",
    estimatedTime: false,
    t: 0,
    presentationMs: 4,
    mediaTime: 12,
    presentedFrames: 100,
  } as const;
  record(5, video);
  const camera = {
    kind: "camera",
    captureId: 0,
    sourceTimestampMs: 90000,
    timestampSource: "capture",
    frame: { atMs: 0, hands: [] },
    estimatedTime: false,
    presentedFrames: 100,
    frameRate: 60,
    frameAcquireMs: 1,
    workerEnqueueMs: 6,
    workerStartMs: 8,
    delegate: "GPU",
    detectMs: 7,
    rasterMs: 0,
    opticalFlowMs: 1,
    silhouetteMs: 2,
    cueMs: 1,
    workerPublishMs: 19,
    mainReceiveMs: 20,
  } as const;
  record(21, camera);
  record(21, { kind: "mark", t: 21, text: "interleaved" });
  record(22, { kind: "output", value: { ...output(0, hand()), captureId: 0 } });
  record(23, { ...camera, detectMs: 999 });
  record(24, {
    kind: "output",
    value: { ...output(24, hand(88)), captureId: 0 },
  });
  record(28, {
    kind: "render",
    t: 25,
    pads: [],
    poseCaptureId: 0,
    predictionHorizonMs: 4,
    rootSolveMs: 0.5,
    ikMs: 0.75,
    meshUpdateMs: 1,
    renderSubmitMs: 28,
    gpuFrameMs: 1.5,
    gpuDisjoint: false,
    profileVersion: "p1",
    trackId: 42,
  });
  record(44, {
    kind: "render",
    t: 40,
    pads: [],
    poseCaptureId: 0,
    meshUpdateMs: 2,
    renderSubmitMs: 44,
    gpuFrameMs: 999,
    gpuDisjoint: true,
  });
  record(50, {
    kind: "camera",
    captureId: 1,
    frame: { atMs: 40, hands: [] },
    timestampSource: "presentation",
    estimatedTime: true,
    delegate: "CPU",
  });
  record(52, {
    kind: "output",
    value: { ...output(40, hand(2)), captureId: 1 },
  });
  record(60, {
    kind: "render",
    t: 57,
    pads: [],
    poseCaptureId: 1,
    renderSubmitMs: 60,
  });
  record(72, {
    kind: "camera",
    captureId: 2,
    frame: { atMs: 70, hands: [] },
    timestampSource: "callback",
    estimatedTime: true,
  });
  record(73, {
    kind: "output",
    value: { ...output(70, { ...hand(), state: "stale" }), captureId: 2 },
  });
  record(74, { kind: "render", t: 73, pads: [], poseCaptureId: 2 });
  record(84, { kind: "render", t: 82, pads: [], renderSubmitMs: 84 });
  record(100, { ...video, mediaTime: 12.1, presentedFrames: 106 });
  log.stop();
  const data = handKpi(read());
  expect(data.source.fps).toBeCloseTo(60);
  expect(data.camera).toMatchObject({
    n: 3,
    fps: 30,
    frameRates: { 60: 1 },
    delegates: { GPU: 1, CPU: 1 },
    timestampSources: { capture: 1, presentation: 1, callback: 1 },
    frameAcquireMs: { p50: 1 },
    captureToStartMs: { p50: 8 },
    queueMs: { p50: 2 },
    detectMs: { n: 1, p50: 7 },
    rasterMs: { p50: 0 },
    opticalFlowMs: { p50: 1 },
    silhouetteMs: { p50: 2 },
    cueMs: { p50: 1 },
    workerMs: { p50: 11 },
    transferMs: { p50: 1 },
    arrivalMs: { max: 20 },
    captureToPublishMs: { n: 1, p50: 19 },
  });
  expect(data.pose).toMatchObject({
    n: 2,
    fps: 20,
    captureToPoseMs: { n: 1, p50: 22 },
    poseToSubmitMs: { n: 2, p50: 7 },
    sampleToSubmitMs: { n: 2, p50: 24 },
    captureToSubmitMs: { n: 1, p50: 28 },
  });
  expect(data.render).toMatchObject({
    n: 5,
    submissions: 4,
    fps: 40,
    meshUpdateFps: 20,
    rootSolveMs: { p50: 0.5 },
    ikMs: { p50: 0.75 },
    predictionHorizonMs: { p50: 4 },
    meshUpdateMs: { n: 2, p50: 1.5 },
    frameToSubmitMs: { n: 4, p50: 3 },
    gpuFrameMs: { n: 1, p50: 1.5 },
    gpuDisjointCount: 1,
  });
  expect(data.motion.wrist.rmsMm).toBeCloseTo(2);
  const text = table(data);
  expect(text).toMatch(/Fresh pose FPS\s+2\s+20\.00\s+>= 29\s+FAIL/);
  expect(text).toMatch(/Capture to first submission\s+1\s+28\.00/);
  expect(text).toContain("Delegates: GPU=1, CPU=1");
});

it("rejects missing, unrelated, incomplete and out-of-order poses and duplicate legacy counters", () => {
  const { log, read } = setup();
  const camera = {
    kind: "camera",
    frame: { atMs: 10, hands: [] },
    estimatedTime: true,
  } as const;
  log.add({ ...camera, presentedFrames: 3 });
  log.add({ ...camera, presentedFrames: 3 });
  log.add(camera);
  log.add({ kind: "output", value: { ...output(10, hand()), captureId: 4 } });
  log.add({ ...camera, captureId: 4 });
  log.add({ ...camera, captureId: 5 });
  log.add({ ...camera, captureId: 6 });
  log.add({
    kind: "output",
    value: { ...output(10, { ...hand(), joints: [] }), captureId: 6 },
  });
  log.add({ ...camera, presentedFrames: 8 });
  const data = handKpi({ ...read(), version: 1 });
  expect(data.camera.n).toBe(6);
  expect(data.camera.captureToPublishMs.n).toBe(0);
  expect(data.pose).toMatchObject({ n: 0, fps: null });
  expect(data.source.fps).toBeNull();
  expect(data.render.gpuDisjointCount).toBeNull();
});

it("requires advancing media time and presentation counters to measure source FPS", () => {
  const { log, read } = setup();
  const start = {
    kind: "videoFrame",
    t: 0,
    estimatedTime: true,
    presentationMs: 0,
    mediaTime: 10,
    presentedFrames: 100,
  } as const;
  log.add(start);
  expect(handKpi(read()).source.fps).toBeNull();
  log.add({ ...start, t: 40, mediaTime: 10.04, presentedFrames: 1 });
  expect(handKpi(read()).source.fps).toBeNull();
});

it("times dispatch to key at p95 separately from assignment and ignores invalid durations", () => {
  const { log, read } = setup();
  const event = { t: -10, data: [144, 60, 0] };
  for (const keyStateUpdatedMs of [9, 10, 11]) {
    log.add({
      kind: "midi",
      event,
      midiDispatchMs: 10,
      keyStateUpdatedMs,
      assignmentCompletedMs: keyStateUpdatedMs + 4,
    });
  }
  log.add({ kind: "midi", event, midiDispatchMs: 12 });
  const data = handKpi(read());
  expect(data.midi.dispatchToKeyMs).toMatchObject({ n: 2, p95: 0.95 });
  expect(data.midi.assignmentMs).toMatchObject({ n: 3, p50: 4 });
  expect(table(data)).toMatch(/MIDI dispatch to key p95\s+2\s+0\.95/);
});

it("summarizes both service modes, missing hands, failures and publication times", () => {
  const { log, read } = setup();
  log.add({
    kind: "depth",
    mode: "full",
    pointCount: 35,
    ms: 100,
    status: "ok",
  });
  log.add({
    kind: "depth",
    mode: "crop",
    pointCount: 0,
    ms: 500,
    status: "timeout",
  });
  log.add({
    kind: "wilor",
    handsReturned: 2,
    hasMesh: true,
    ms: 80,
    status: "ok",
  });
  log.add({
    kind: "wilor",
    handsReturned: 0,
    hasMesh: false,
    ms: 50,
    status: "error",
  });
  log.add({ kind: "refinement", handMode: "mano", ms: 14 });
  log.add({
    kind: "render",
    t: 1,
    pads: [],
    visibilityReason: "visible",
    trackedInZone: true,
  });
  log.add({
    kind: "render",
    t: 2,
    pads: [],
    visibilityReason: "hidden",
    trackedInZone: true,
  });
  log.add({
    kind: "render",
    t: 3,
    pads: [],
    visibilityReason: "zone-out",
    trackedInZone: false,
  });
  const data = handKpi(read());
  expect(data.depth).toMatchObject({
    pointCount: 35,
    modes: { full: 1, crop: 1 },
    ok: 1,
    timeouts: 1,
    ms: { n: 2, p50: 300, p90: 460, max: 500 },
  });
  expect(data.wilor).toMatchObject({
    handsReturned: 2,
    withMesh: 1,
    errors: 1,
  });
  expect(data.refinement).toMatchObject({
    modes: { mano: 1 },
    ms: { p90: 14 },
  });
  expect(data.render.visibleInZonePct).toBe(50);
  expect(table(data)).toContain("withMesh=1");
});

it("counts tip jumps even in quiet palms, and breaks tracks at gaps, losses, resets and identity changes", () => {
  const a = hand(),
    b = hand(1);
  b.joints[4] = { ...center, y: 2 };
  const frames = [
    a,
    b,
    { ...a, handId: "next" },
    a,
    { ...b, state: "stale" as const },
    a,
    hand(26),
  ].map((h, t) => ({ t, hands: [h] }));
  frames.push({ t: 150, hands: [a] });
  const result = motion(frames);
  expect(result.wrist.n).toBe(1);
  expect(result.landmarks.n).toBe(21);
  expect(result.fingers.map((f) => f.jumpPct)).toEqual([100, 50, 50, 50, 50]);
  const { log, read } = setup();
  log.add({ kind: "output", value: output(0, a) });
  log.add({ kind: "reset", t: 10 });
  log.add({ kind: "output", value: output(20, b) });
  expect(handKpi(read()).motion.fingers[0]?.jumpPct).toBeNull();
});

it("uses the capture offset, counts one held decision and applies labels before matching", () => {
  const { log, observe, read } = setup();
  observe(0, 3);
  observe(40, 8);
  const note = log.add({
    kind: "midi",
    event: { t: 25, data: [144, 60, 120] },
  });
  const choice = { side: "R" as const, finger: 2 as const };
  const decision = {
    chosen: choice,
    onSeq: note.seq,
    ranked: [{ ...choice, distanceW: 1, score: 1 }],
    pitch: 60,
    frameMs: 20,
    reason: "matched",
    margin: 1,
    contact: null,
  };
  const value = { ...output(60), changes: [decision], held: [decision] };
  log.add({ kind: "output", value });
  log.add({ kind: "output", value });
  expect(handKpi(read()).midi.n).toBe(0);
  log.add({ kind: "label", onSeq: note.seq, actual: { side: "R", finger: 1 } });
  log.add({ kind: "midi", event: { t: 25, data: [144, 60, 0] } });
  log.add({ kind: "midi", event: { t: 500, data: [144, 60, 1] } });
  const data = handKpi(read()).midi;
  expect(data).toMatchObject({
    n: 1,
    noteOns: 2,
    heldMm: { n: 1, p50: pitchMm },
  });
  expect(data.lateralMm.p90).toBeCloseTo(3);
  expect(data.spatialMm.p50).toBeCloseTo(3);
  log.add({ kind: "label", onSeq: note.seq, actual: null });
  expect(handKpi(read()).midi.n).toBe(0);
});

it("falls back to joint tips and render pads, and ignores keys outside the board", () => {
  const { log, read } = setup();
  log.add({ kind: "midi", event: { t: 0, data: [144, 60, 1] } });
  log.add({ kind: "midi", event: { t: 0, data: [144, 12, 1] } });
  log.add({
    kind: "render",
    t: 0,
    pads: [{ side: "R", finger: 1, ...center }],
  });
  expect(handKpi(read()).midi.spatialMm.p90).toBeCloseTo(0);
  log.add({
    kind: "output",
    value: output(0, { ...hand(4), tips: [] }, { ...hand(), state: "lost" }),
  });
  expect(handKpi(read()).midi.spatialMm.p90).toBeCloseTo(4);
});

it("prints deterministic tables and JSON in argument order and rejects invalid input", () => {
  const dir = mkdtempSync(join(tmpdir(), "kpi-"));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const paths = ["b.json", "a.json"].map((file) => join(dir, file));
  const { read } = setup();
  for (const path of paths) writeFileSync(path, JSON.stringify(read()));
  const text = run(paths);
  expect(text.indexOf("b.json")).toBeLessThan(text.indexOf("a.json"));
  expect(text).not.toMatch(/NaN|Infinity/);
  const json = run(["--json", ...paths]);
  expect(json).toBe(run([...paths, "--json"]));
  expect(JSON.parse(json)).toMatchObject([
    { file: "b.json" },
    { file: "a.json" },
  ]);
  expect(() => run(["--json"])).toThrow("Usage");
  expect(() => run(["--bad"])).toThrow("Usage");
  expect(() => run([dir])).toThrow("Cannot read session");
});
