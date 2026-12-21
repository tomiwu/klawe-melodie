import { expect, it } from "vitest";
import type { Entry, Session } from "./session";
import { summarizeSync } from "./sync";

function note(seq: number, pitch: number, kind: "noteOn" | "noteOff"): Entry {
  return {
    kind: "midi",
    seq,
    receivedMs: seq * 100,
    event: { t: seq, data: [144, pitch, 90] },
    message: { kind, channel: 1, note: pitch, velocity: 90 },
  };
}

function frame(seq: number, t: number, secondary = false): Entry {
  return {
    kind: secondary ? "secondaryVideoFrame" : "videoFrame",
    seq,
    receivedMs: t,
    t,
    mediaTime: t / 1000,
    presentedFrames: seq,
    presentationMs: t,
    estimatedTime: false,
  };
}

function session(entries: Entry[], extra: Partial<Session> = {}): Session {
  return {
    version: 2,
    build: "test",
    model: "fixture",
    mirrored: false,
    imageSize: [1, 1],
    offsetMs: 0,
    entries: entries.map((e, i) => ({ ...e, seq: i + 1 })),
    ...extra,
  };
}

it("reports no video for a session without a video start", () => {
  expect(summarizeSync(session([]))).toEqual({
    c4Strikes: 0,
    c4TimesMs: [],
    videoFrames: 0,
    secondaryVideoFrames: 0,
    videoStartOffsetMs: null,
    secondaryVideoStartOffsetMs: null,
    syncErrorMs: null,
    alignmentMeasured: false,
    cameraFps: null,
    status: "no_video",
  });
});

it("counts only C4 note-on events and needs three of them", () => {
  const entries = [
    note(1, 60, "noteOn"),
    note(2, 60, "noteOff"),
    note(3, 62, "noteOn"),
    note(4, 60, "noteOn"),
  ];
  const summary = summarizeSync(session(entries, { videoStartMs: 10 }));
  expect(summary.c4Strikes).toBe(2);
  expect(summary.c4TimesMs).toEqual([100, 400]);
  expect(summary.status).toBe("needs_c4");
});

it("records markers with three strikes and derives offsets and frame rate", () => {
  const entries = [
    note(1, 60, "noteOn"),
    note(2, 60, "noteOn"),
    note(3, 60, "noteOn"),
    frame(4, 0),
    frame(5, 100),
    frame(6, 200),
    frame(7, 50, true),
  ];
  const summary = summarizeSync(
    session(entries, {
      sessionStartMs: 1000,
      videoStartMs: 1040,
      secondaryVideoStartMs: 1075,
    }),
  );
  expect(summary).toMatchObject({
    c4Strikes: 3,
    videoFrames: 3,
    secondaryVideoFrames: 1,
    videoStartOffsetMs: 40,
    secondaryVideoStartOffsetMs: 75,
    syncErrorMs: null,
    alignmentMeasured: false,
    cameraFps: 10,
    status: "markers_recorded",
  });
});

it("has no frame rate for a single frame", () => {
  expect(summarizeSync(session([frame(1, 5)])).cameraFps).toBeNull();
});
