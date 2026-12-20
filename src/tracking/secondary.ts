import type { Sample, Session } from "./session";
import { videoType } from "./video";

export type SecondaryHooks = {
  add: (sample: Sample) => void;
  time: (stamp: number) => number;
  finish: (blob?: Blob) => void;
};

export type SecondaryCapture = { stop: () => void };

const TIMESLICE_MS = 250;

export function cameraChoices(devices: MediaDeviceInfo[], excludeId?: string) {
  return devices.filter(
    (d) => d.kind === "videoinput" && d.deviceId && d.deviceId !== excludeId,
  );
}

export async function listCameras(excludeId?: string) {
  const media = navigator.mediaDevices as MediaDevices | undefined;
  const devices = await media?.enumerateDevices().catch(() => []);
  return cameraChoices(devices ?? [], excludeId);
}

export function openSecondary(deviceId: string) {
  return navigator.mediaDevices.getUserMedia({
    video: { deviceId: { exact: deviceId } },
    audio: false,
  });
}

export function releaseStream(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}

function frameSample(
  frame: VideoFrameCallbackMetadata,
  time: SecondaryHooks["time"],
): Sample {
  return {
    kind: "secondaryVideoFrame",
    t: time(frame.captureTime ?? frame.presentationTime),
    estimatedTime: frame.captureTime === undefined,
    presentationMs: time(frame.presentationTime),
    mediaTime: frame.mediaTime,
    presentedFrames: frame.presentedFrames,
  };
}

function logFrames(stream: MediaStream, hooks: SecondaryHooks) {
  const video = document.createElement("video");
  video.muted = true;
  video.srcObject = stream;
  let live = true;
  const tick: VideoFrameRequestCallback = (_, frame) => {
    if (!live) return;
    video.requestVideoFrameCallback(tick);
    hooks.add(frameSample(frame, hooks.time));
  };
  video.requestVideoFrameCallback(tick);
  void video.play().catch(() => undefined);
  return () => {
    live = false;
    video.pause();
    video.srcObject = null;
  };
}

function collect(encoder: MediaRecorder, session: Session, mime: string) {
  const chunks: Blob[] = [];
  encoder.onstart = () => {
    session.secondaryVideoStartedEventMs = performance.now();
  };
  encoder.ondataavailable = (e) => {
    if (!e.data.size) return;
    session.secondaryVideoFirstDataMs ??= performance.now();
    if (Number.isFinite(e.timecode))
      session.secondaryVideoFirstTimecode ??= e.timecode;
    chunks.push(e.data);
  };
  return () => (chunks.length ? new Blob(chunks, { type: mime }) : undefined);
}

function encoderFor(stream: MediaStream) {
  if (typeof MediaRecorder === "undefined") return;
  const mime = videoType((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) return;
  return { mime, encoder: new MediaRecorder(stream, { mimeType: mime }) };
}

function begin(
  stream: MediaStream,
  session: Session,
  hooks: SecondaryHooks,
): SecondaryCapture | undefined {
  const made = encoderFor(stream);
  if (!made) return;
  const { encoder, mime } = made;
  const blob = collect(encoder, session, mime);
  const stopFrames = logFrames(stream, hooks);
  encoder.onstop = () => {
    session.secondaryVideoStopMs ??= performance.now();
    stopFrames();
    releaseStream(stream);
    hooks.finish(blob());
  };
  session.secondaryVideoStartMs = performance.now();
  session.secondaryVideoMimeType = mime;
  encoder.start(TIMESLICE_MS);
  return {
    stop: () => {
      if (encoder.state === "inactive") return;
      session.secondaryVideoStopMs = performance.now();
      encoder.stop();
    },
  };
}

export function captureSecondary(
  stream: MediaStream,
  session: Session,
  hooks: SecondaryHooks,
): SecondaryCapture | undefined {
  try {
    return begin(stream, session, hooks);
  } catch {
    return;
  }
}
