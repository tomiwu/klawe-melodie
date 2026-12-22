import { expect, it, vi } from "vitest";
import {
  cameraDenied,
  chooseCamera,
  deviceVideo,
  isExternal,
  openMainCamera,
  poseCameraChanged,
  saveCamera,
  savedCamera,
} from "./main-camera";

const camera = (deviceId: string, label: string) =>
  ({ kind: "videoinput", deviceId, label }) as MediaDeviceInfo;
const facetime = camera("f", "FaceTime HD Camera");
const iphone = camera("i", "iPhone (Tomasz) Camera");
const usb = camera("u", "HD Pro Webcam C920");
const all = [facetime, iphone, usb];
const hidden = [camera("", "")];

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  };
}

function isStream(value: object): value is MediaStream {
  return "getVideoTracks" in value;
}

function opened(deviceId?: string) {
  const track = { stop: vi.fn(), getSettings: () => ({ deviceId }) };
  const tracks = [track];
  const stream = { getTracks: () => tracks, getVideoTracks: () => tracks };
  if (!isStream(stream)) throw new Error("unreachable");
  return { stream, stop: track.stop };
}

const failure = (name: string) => new DOMException("x", name);

function media(
  lists: MediaDeviceInfo[][],
  open: (video: MediaTrackConstraints | true) => MediaStream,
) {
  const calls: unknown[] = [];
  let index = 0;
  return {
    calls,
    enumerateDevices: () =>
      Promise.resolve(lists[Math.min(index++, lists.length - 1)] ?? []),
    getUserMedia: (constraints?: MediaStreamConstraints) => {
      const video = constraints?.video as MediaTrackConstraints | true;
      calls.push(video);
      return new Promise<MediaStream>((resolve) => {
        resolve(open(video));
      });
    },
  };
}

it("separates external cameras from built-in and phone cameras", () => {
  expect(isExternal("HD Pro Webcam C920")).toBe(true);
  for (const label of [
    "",
    "FaceTime HD Camera",
    "Built-in Camera",
    "Integrated Webcam",
    "iPhone (Tomasz) Camera",
    "Continuity Camera",
    "camera2 0, facing back",
    "Back Camera",
  ])
    expect(isExternal(label), label).toBe(false);
});

it("uses the saved camera, then an external camera, then the default", () => {
  expect(chooseCamera(all, "i")).toBe("i");
  expect(chooseCamera(all, "absent")).toBe("u");
  expect(chooseCamera(all, null)).toBe("u");
  expect(chooseCamera([facetime, iphone], null)).toBeUndefined();
  expect(chooseCamera(hidden, "i")).toBeUndefined();
});

it("stores the choice and detects a change of the pose camera", () => {
  const storage = memory();
  expect(savedCamera(storage)).toBeNull();
  saveCamera(storage, "u");
  expect(savedCamera(storage)).toBe("u");
  expect(poseCameraChanged(storage, undefined)).toBe(false);
  expect(poseCameraChanged(storage, "u")).toBe(true);
  expect(poseCameraChanged(storage, "u")).toBe(false);
  expect(poseCameraChanged(storage, "f")).toBe(true);
});

it("opens the chosen device without facingMode", async () => {
  const { stream } = opened();
  const source = media([all], () => stream);
  expect(await openMainCamera(source, "f")).toEqual({ stream, id: "f" });
  expect(source.calls).toEqual([
    {
      deviceId: { exact: "f" },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
  ]);
});

it("retries the same device without size limits", async () => {
  const { stream } = opened();
  const source = media([all], (video) => {
    if (video !== true && video.width) throw failure("OverconstrainedError");
    return stream;
  });
  expect((await openMainCamera(source, "u")).id).toBe("u");
  expect(source.calls).toEqual(deviceVideo("u"));
});

it("uses the default camera when the chosen camera fails", async () => {
  const { stream } = opened("f");
  const source = media([all], (video) => {
    if (video !== true) throw failure("NotReadableError");
    return stream;
  });
  expect((await openMainCamera(source, "u")).id).toBe("f");
  expect(source.calls).toHaveLength(4);
});

it("stops at the first refusal", async () => {
  const refuse = () => {
    throw failure("NotAllowedError");
  };
  for (const list of [all, []]) {
    const source = media([list], refuse);
    const error: unknown = await openMainCamera(source, null).catch(
      (e: unknown) => e,
    );
    expect(cameraDenied(error)).toBe(true);
    expect(source.calls).toHaveLength(1);
  }
  expect(cameraDenied("x")).toBe(false);
});

it("changes to the preferred camera when permission shows the labels", async () => {
  const first = opened("f");
  const next = opened();
  const source = media([hidden, all], (video) =>
    video !== true && video.deviceId ? next.stream : first.stream,
  );
  expect((await openMainCamera(source, null)).id).toBe("u");
  expect(first.stop).toHaveBeenCalledOnce();
  expect(next.stop).not.toHaveBeenCalled();
});

it("keeps the first camera when it is correct or the preferred one fails", async () => {
  const same = opened("u");
  const only = media([hidden, all], () => same.stream);
  expect((await openMainCamera(only, null)).id).toBe("u");
  expect(only.calls).toHaveLength(1);
  const first = opened("f");
  const broken = media([hidden, all], (video) => {
    if (video !== true && video.deviceId) throw failure("NotReadableError");
    return first.stream;
  });
  expect((await openMainCamera(broken, null)).id).toBe("f");
  expect(first.stop).not.toHaveBeenCalled();
});

it("opens the default camera when the device list fails", async () => {
  const { stream } = opened("f");
  const source = {
    ...media([], () => stream),
    enumerateDevices: () => Promise.reject(new Error("x")),
  };
  expect((await openMainCamera(source, null)).id).toBe("f");
});
