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
