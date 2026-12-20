import type { Entry, Session } from "./session";

export type SyncSummary = {
  c4Strikes: number;
  c4TimesMs: number[];
  videoFrames: number;
  secondaryVideoFrames: number;
  videoDelayMs: number | null;
  secondaryVideoDelayMs: number | null;
  cameraFps: number | null;
  status: "ready" | "needs_c4" | "no_video";
};

const C4 = 60;
const REQUIRED_STRIKES = 3;
const MS_PER_SECOND = 1000;

function isC4(entry: Entry) {
  return (
    entry.kind === "midi" &&
    entry.message?.kind === "noteOn" &&
    entry.message.note === C4
  );
}

function delay(start: number | undefined, origin: number | undefined) {
  return start === undefined || origin === undefined ? null : start - origin;
}

function fps(times: number[]) {
  const span = (times.at(-1) ?? 0) - (times[0] ?? 0);
  return times.length < 2 || span <= 0
    ? null
    : ((times.length - 1) * MS_PER_SECOND) / span;
}

function status(session: Session, strikes: number): SyncSummary["status"] {
  if (session.videoStartMs === undefined) return "no_video";
  return strikes >= REQUIRED_STRIKES ? "ready" : "needs_c4";
}

export function summarizeSync(session: Session): SyncSummary {
  const c4 = session.entries.filter(isC4);
  const frames = session.entries.flatMap((e) =>
    e.kind === "videoFrame" ? [e.t] : [],
  );
  const secondary = session.entries.filter(
    (e) => e.kind === "secondaryVideoFrame",
  );
  return {
    c4Strikes: c4.length,
    c4TimesMs: c4.map((e) => e.receivedMs),
    videoFrames: frames.length,
    secondaryVideoFrames: secondary.length,
    videoDelayMs: delay(session.videoStartMs, session.sessionStartMs),
    secondaryVideoDelayMs: delay(
      session.secondaryVideoStartMs,
      session.sessionStartMs,
    ),
    cameraFps: fps(frames),
    status: status(session, c4.length),
  };
}
