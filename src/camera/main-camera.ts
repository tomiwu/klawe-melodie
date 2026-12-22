import { cameraChoices, releaseStream } from "../tracking/secondary";

export interface OpenCamera {
  stream: MediaStream;
  id: string | undefined;
}

type Media = Pick<MediaDevices, "enumerateDevices" | "getUserMedia">;

const SAVED_KEY = "klawe-melodie.mainCamera";
const POSE_KEY = "klawe-melodie.poseCamera";
const DENIED_ERRORS = new Set(["NotAllowedError", "PermissionDeniedError"]);
const NOT_EXTERNAL =
  /facetime|built-?in|integrated|iphone|ipad|continuity|desk view|virtual|facing (front|back)|^(front|back) /i;
const DEFAULT_VIDEO: (MediaTrackConstraints | true)[] = [
  { width: 1280, height: 720, facingMode: "user" },
  true,
];

export function isExternal(label: string) {
  return label !== "" && !NOT_EXTERNAL.test(label);
}

export function chooseCamera(devices: MediaDeviceInfo[], saved: string | null) {
  const cameras = cameraChoices(devices);
  const chosen =
    cameras.find((c) => c.deviceId === saved) ??
    cameras.find((c) => isExternal(c.label));
  return chosen?.deviceId;
}

export function savedCamera(storage: Pick<Storage, "getItem">) {
  return storage.getItem(SAVED_KEY);
}

export function saveCamera(storage: Pick<Storage, "setItem">, id: string) {
  storage.setItem(SAVED_KEY, id);
}

export function poseCameraChanged(
  storage: Pick<Storage, "getItem" | "setItem">,
  id: string | undefined,
) {
  if (!id || storage.getItem(POSE_KEY) === id) return false;
  storage.setItem(POSE_KEY, id);
  return true;
}

export function cameraDenied(error: unknown) {
  return error instanceof Error && DENIED_ERRORS.has(error.name);
}

export function deviceVideo(id: string): MediaTrackConstraints[] {
  const deviceId = { exact: id };
  return [
    { deviceId, width: { ideal: 1280 }, height: { ideal: 720 } },
    { deviceId },
  ];
}

async function firstWorking(
  media: Media,
  attempts: (MediaTrackConstraints | true)[],
) {
  let failure: unknown;
  for (const video of attempts) {
    try {
      return await media.getUserMedia({ video, audio: false });
    } catch (error) {
      if (cameraDenied(error)) throw error;
      failure = error;
    }
  }
  throw failure;
}

async function openDevice(media: Media, id: string): Promise<OpenCamera> {
  return { stream: await firstWorking(media, deviceVideo(id)), id };
}

async function openDefault(media: Media): Promise<OpenCamera> {
  const stream = await firstWorking(media, DEFAULT_VIDEO);
  return { stream, id: stream.getVideoTracks()[0]?.getSettings().deviceId };
}

async function choice(media: Media, saved: string | null) {
  return chooseCamera(await media.enumerateDevices().catch(() => []), saved);
}

async function preferChoice(
  media: Media,
  first: OpenCamera,
  saved: string | null,
) {
  const id = await choice(media, saved);
  if (!id || id === first.id) return first;
  try {
    const next = await openDevice(media, id);
    releaseStream(first.stream);
    return next;
  } catch {
    return first;
  }
}

export async function openMainCamera(media: Media, saved: string | null) {
  const id = await choice(media, saved);
  if (!id) return preferChoice(media, await openDefault(media), saved);
  try {
    return await openDevice(media, id);
  } catch (error) {
    if (cameraDenied(error)) throw error;
    return openDefault(media);
  }
}
