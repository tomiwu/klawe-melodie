import type { Camera } from "../world/camera";
import type { Raster } from "../world/point-cloud";
import type { InputSignals } from "../signal/input-signals";
import type { VisionClient, VisionModel } from "./local-vision-client";
import { keyBoxes } from "./visual-cues";
import { keyboardRoi, refineWithMirage, type Box } from "./mirage-signal";
import { withPose } from "./wilor-signal";
import type { HandFrame } from "./types";

const CHUNK = 0x8000;

export function toBase64(bytes: Uint8ClampedArray) {
  let text = "";
  for (let i = 0; i < bytes.length; i += CHUNK)
    text += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(text);
}

export function encodeFrame(raster: Raster, roi: Box | undefined) {
  const { width, height } = raster;
  const image = { width, height, rgba: toBase64(raster.rgba) };
  return JSON.stringify(roi ? { ...image, roi } : image);
}

export function localVision(
  client: VisionClient,
  now = () => performance.now(),
) {
  let known: { camera: Camera; roi: Box | undefined } | undefined;
  function roiFor(camera: Camera | undefined) {
    if (!camera) return undefined;
    if (known?.camera !== camera)
      known = { camera, roi: keyboardRoi(keyBoxes(camera)) };
    return known.roi;
  }
  function offer(raster: Raster, camera: Camera | undefined) {
    if (client.mirage.status() === "off" && client.wilor.status() === "off")
      return;
    const body = encodeFrame(raster, roiFor(camera));
    client.mirage.submit(body);
    client.wilor.submit(body);
  }
  function process(
    raster: Raster | undefined,
    frame: HandFrame,
    camera?: Camera,
  ): HandFrame {
    if (frame.hands.length === 0) return frame;
    if (raster) offer(raster, camera);
    const at = now();
    const refined = refineWithMirage(frame.hands, client.mirage.read(at));
    const posed = withPose(refined, client.wilor.read(at));
    return posed === frame.hands ? frame : { ...frame, hands: posed };
  }
  return {
    process,
    sync(state: Pick<InputSignals, "mirageModel" | "wilorModel">) {
      client.mirage.setEnabled(state.mirageModel);
      client.wilor.setEnabled(state.wilorModel);
    },
    status: (model: VisionModel) => client[model].status(),
    subscribe: client.subscribe,
    reset() {
      client.mirage.clear();
      client.wilor.clear();
    },
  };
}

export type LocalVision = ReturnType<typeof localVision>;
