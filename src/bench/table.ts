import type { HandKpi } from "./hand-kpi";

type Value = number | null;
type Timing = HandKpi["camera"]["detectMs"];

function display(value: Value) {
  return value === null ? "N/A" : value.toFixed(2);
}

function verdict(values: Value[], limits: number[], minimum: boolean) {
  if (values.slice(0, limits.length).includes(null)) return "N/A";
  if (!limits.length) return "";
  const pass = limits.every((limit, i) =>
    minimum ? Number(values[i]) >= limit : Number(values[i]) <= limit,
  );
  return pass ? "PASS" : "FAIL";
}

function row(
  name: string,
  n: number,
  values: Value[],
  limits: number[] = [],
  minimum = false,
) {
  const sign = minimum ? ">=" : "<=";
  const target = limits.length ? `${sign} ${limits.join(" / ")}` : "";
  const measured = values.map(display).join(" / ");
  return [
    name.padEnd(29),
    String(n).padStart(6),
    measured.padEnd(29),
    target.padEnd(20),
    verdict(values, limits, minimum),
  ]
    .join("  ")
    .trimEnd();
}

function timing(name: string, ms: Timing, limits?: number[]) {
  return row(name, ms.n, [ms.p50, ms.p90, ms.p99], limits);
}

function details(name: string, values: Record<string, number>) {
  const parts = Object.entries(values).map(([key, n]) => `${key}=${String(n)}`);
  return `${name}: ${parts.join(", ") || "N/A"}`;
}

function serviceRows({ depth, wilor, refinement }: HandKpi) {
  const status = (name: string, data: HandKpi["depth"] | HandKpi["wilor"]) =>
    row(
      name,
      data.ms.n,
      data.ms.n ? [data.errors, data.timeouts] : [null, null],
      [0, 0],
    );
  return [
    timing("Depth HTTP", depth.ms, [350, 550]),
    timing("WiLoR HTTP", wilor.ms, [500]),
    timing("Refinement publish", refinement.ms),
    status("Depth errors / timeouts", depth),
    status("WiLoR errors / timeouts", wilor),
    details(
      "Depth",
      depth.ms.n ? { ...depth.modes, points: depth.pointCount } : {},
    ),
    details(
      "WiLoR",
      wilor.ms.n
        ? { hands: wilor.handsReturned, withMesh: wilor.withMesh }
        : {},
    ),
    details("Refinement", refinement.modes),
  ];
}

function motionRows({ motion, midi }: HandKpi) {
  const { wrist, landmarks, fingers } = motion;
  const { lateralMm, spatialMm, heldMm } = midi;
  return [
    row("Wrist RMS / p95 mm", wrist.n, [wrist.rmsMm, wrist.p95Mm], [1.2, 2.5]),
    row(
      "All joints RMS / p95 mm",
      landmarks.n,
      [landmarks.rmsMm, landmarks.p95Mm],
      [1.5, 3],
    ),
    ...fingers.map((f) =>
      row(
        `${f.name} jumps % / RMS mm`,
        f.n,
        [f.jumpPct, f.rmsMm],
        f.name === "thumb" ? [0.3, 1.8] : [0.3],
      ),
    ),
    row("MIDI X p50 / p90 mm", midi.n, [lateralMm.p50, lateralMm.p90], [4, 9]),
    row(
      "MIDI 3D p50 / p90 mm",
      midi.n,
      [spatialMm.p50, spatialMm.p90],
      [12, 22],
    ),
    row("Held p50 / p90 mm", heldMm.n, [heldMm.p50, heldMm.p90], [2, 6]),
    details("MIDI", { noteOns: midi.noteOns, matched: midi.n }),
  ];
}

function latencyRows({ camera, pose, render, midi }: HandKpi) {
  return [
    "Latency in ms: p50 / p90 / p99 unless noted",
    timing("Frame acquisition", camera.frameAcquireMs),
    timing("Sample to processing start", camera.captureToStartMs),
    timing("Worker queue", camera.queueMs),
    timing("Detection", camera.detectMs, [20, 30, 38]),
    timing("Raster", camera.rasterMs),
    timing("Optical flow", camera.opticalFlowMs),
    timing("Silhouette", camera.silhouetteMs),
    timing("Other visual cues", camera.cueMs),
    timing("Worker start to publish", camera.workerMs),
    timing("Publish to main receipt", camera.transferMs),
    timing("Sample to main receipt", camera.arrivalMs),
    timing("Capture to publication", camera.captureToPublishMs, [25, 35]),
    timing("Capture to fresh pose", pose.captureToPoseMs),
    timing("Pose to first submission", pose.poseToSubmitMs),
    timing("Sample to first submission", pose.sampleToSubmitMs),
    timing("Capture to first submission", pose.captureToSubmitMs, [35]),
    timing("Root solve", render.rootSolveMs),
    timing("IK", render.ikMs),
    timing("Prediction horizon", render.predictionHorizonMs),
    timing("Mesh update", render.meshUpdateMs),
    timing("Frame start to submission", render.frameToSubmitMs),
    timing("GPU frame", render.gpuFrameMs),
    row("GPU disjoint queries", render.gpuQueries, [render.gpuDisjointCount]),
    row(
      "MIDI dispatch to key p95",
      midi.dispatchToKeyMs.n,
      [midi.dispatchToKeyMs.p95],
      [1],
    ),
    timing("MIDI key to assignment", midi.assignmentMs),
  ];
}

export function table(data: HandKpi) {
  const { source, camera, pose, render } = data;
  return [
    "Metric                              n  Value                          Target                Result",
    row("Source FPS", source.n, [source.fps]),
    row("Processed FPS", camera.n, [camera.fps], [24], true),
    row("Fresh pose FPS", pose.n, [pose.fps], [29], true),
    row("Mesh update FPS", render.meshUpdateMs.n, [render.meshUpdateFps]),
    row("Render FPS", render.submissions || render.n, [render.fps], [55], true),
    details("Camera settings (Hz)", camera.frameRates),
    details("Timestamp sources", camera.timestampSources),
    details("Delegates", camera.delegates),
    row(
      "At least 1 / 2 hands %",
      camera.n,
      [camera.oneOrMorePct, camera.twoOrMorePct],
      [99, 92],
      true,
    ),
    row("Visible %", render.n, [render.visiblePct]),
    row(
      "Visible in zone %",
      render.trackedInZone,
      [render.visibleInZonePct],
      [99.5],
      true,
    ),
    details("Visibility", render.reasons),
    ...latencyRows(data),
    ...serviceRows(data),
    ...motionRows(data),
  ].join("\n");
}
