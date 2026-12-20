import { afterEach, expect, it, vi } from "vitest";
import {
  cameraChoices,
  captureSecondary,
  listCameras,
  openSecondary,
  releaseStream,
} from "./secondary";
import type { Session } from "./session";

type Frame = Partial<VideoFrameCallbackMetadata>;

class FakeRecorder {
  static supported = true;
  static data = true;
  static last: FakeRecorder;
  static isTypeSupported = () => FakeRecorder.supported;
  state = "inactive";
  onstart: (() => void) | null = null;
  onstop: (() => void) | null = null;
  ondataavailable: ((e: { data: Blob; timecode: number }) => void) | null =
    null;
  constructor() {
    FakeRecorder.last = this;
  }
  start() {
    this.state = "recording";
    this.onstart?.();
    if (!FakeRecorder.data) return;
    this.ondataavailable?.({ data: new Blob([]), timecode: 1 });
    this.ondataavailable?.({ data: new Blob(["x"]), timecode: 2 });
    this.ondataavailable?.({ data: new Blob(["y"]), timecode: NaN });
  }
  stop() {
    this.state = "inactive";
    this.onstop?.();
  }
}

const fakeVideo = {
  muted: false,
  srcObject: null as unknown,
  callback: undefined as ((now: number, frame: Frame) => void) | undefined,
  pause: vi.fn(),
  play: vi.fn(() => Promise.reject(new Error("blocked"))),
  requestVideoFrameCallback(cb: (now: number, frame: Frame) => void) {
    this.callback = cb;
  },
};

function session(): Session {
  return {
    version: 2,
    build: "t",
    model: "m",
    mirrored: false,
    imageSize: [1, 1],
    offsetMs: 0,
    entries: [],
  };
}

function isStream(value: object): value is MediaStream {
  return "getTracks" in value;
}

function stream() {
  const track = { stop: vi.fn() };
  const media = { getTracks: () => [track] };
  if (!isStream(media)) throw new Error("unreachable");
  return { track, media };
}

function setup() {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal("document", { createElement: () => fakeVideo });
  FakeRecorder.supported = true;
  const added: unknown[] = [];
  const finished: (Blob | undefined)[] = [];
  const hooks = {
    add: (s: unknown) => added.push(s),
    time: (n: number) => n - 100,
    finish: (b?: Blob) => finished.push(b),
  };
  return { added, finished, hooks };
}

afterEach(() => {
  vi.unstubAllGlobals();
  fakeVideo.srcObject = null;
});

it("excludes the primary camera, non-cameras and unnamed devices", () => {
  const device = (kind: string, deviceId: string) =>
    ({ kind, deviceId }) as MediaDeviceInfo;
  const list = [
    device("videoinput", "a"),
    device("videoinput", "b"),
    device("audioinput", "c"),
    device("videoinput", ""),
  ];
  expect(cameraChoices(list, "a").map((d) => d.deviceId)).toEqual(["b"]);
  expect(cameraChoices(list)).toHaveLength(2);
});

it("lists cameras without a media API or when enumeration fails", async () => {
  vi.stubGlobal("navigator", {});
  expect(await listCameras()).toEqual([]);
  vi.stubGlobal("navigator", {
    mediaDevices: { enumerateDevices: () => Promise.reject(new Error("x")) },
  });
  expect(await listCameras()).toEqual([]);
  vi.stubGlobal("navigator", {
    mediaDevices: {
      enumerateDevices: () =>
        Promise.resolve([{ kind: "videoinput", deviceId: "z" }]),
    },
  });
  expect(await listCameras("q")).toHaveLength(1);
});

it("opens the chosen device exactly and without audio", async () => {
  const getUserMedia = vi.fn(() => Promise.resolve("stream"));
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  expect(await openSecondary("cam")).toBe("stream");
  expect(getUserMedia).toHaveBeenCalledWith({
    video: { deviceId: { exact: "cam" } },
    audio: false,
  });
});

it("records, logs frames and releases the stream on stop", () => {
  const { added, finished, hooks } = setup();
  const { track, media } = stream();
  const log = session();
  const capture = captureSecondary(media, log, hooks);
  expect(log.secondaryVideoMimeType).toBe("video/webm;codecs=vp8");
  expect(log.secondaryVideoStartMs).toBeDefined();
  expect(log.secondaryVideoStartedEventMs).toBeDefined();
  expect(log.secondaryVideoFirstDataMs).toBeDefined();
  expect(log.secondaryVideoFirstTimecode).toBe(2);
  fakeVideo.callback?.(0, {
    captureTime: 150,
    presentationTime: 160,
    mediaTime: 0.5,
    presentedFrames: 3,
  });
  fakeVideo.callback?.(0, { presentationTime: 170 });
  expect(added[0]).toEqual({
    kind: "secondaryVideoFrame",
    t: 50,
    estimatedTime: false,
    presentationMs: 60,
    mediaTime: 0.5,
    presentedFrames: 3,
  });
  expect(added[1]).toMatchObject({ t: 70, estimatedTime: true });
  capture?.stop();
  capture?.stop();
  expect(log.secondaryVideoStopMs).toBeDefined();
  expect(track.stop).toHaveBeenCalledOnce();
  expect(finished[0]?.size).toBe(2);
  fakeVideo.callback?.(0, { presentationTime: 1 });
  expect(added).toHaveLength(2);
});

it("finishes without a blob when no data arrived", () => {
  const { finished, hooks } = setup();
  FakeRecorder.data = false;
  const { media } = stream();
  captureSecondary(media, session(), hooks)?.stop();
  FakeRecorder.data = true;
  expect(finished).toEqual([undefined]);
});

it("does not start without an encoder, support or when the recorder throws", () => {
  const { hooks } = setup();
  const { media } = stream();
  FakeRecorder.supported = false;
  expect(captureSecondary(media, session(), hooks)).toBeUndefined();
  vi.stubGlobal("MediaRecorder", undefined);
  expect(captureSecondary(media, session(), hooks)).toBeUndefined();
  vi.stubGlobal(
    "MediaRecorder",
    Object.assign(
      function Broken() {
        throw new Error("no");
      },
      { isTypeSupported: () => true },
    ),
  );
  expect(captureSecondary(media, session(), hooks)).toBeUndefined();
});

it("releases every track", () => {
  const { track, media } = stream();
  releaseStream(media);
  expect(track.stop).toHaveBeenCalledOnce();
});
