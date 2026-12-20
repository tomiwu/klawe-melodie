import { nominal, type Camera } from "../world/camera";
import type { Raster } from "../world/point-cloud";
import type { RoomResult } from "../camera/room-world";
import { parsePly } from "../world/room-ply";
import { buildRoomWorld } from "../world/room-splat";
import type { WorldOutcome } from "./room-control";

export interface RoomShot {
  raster: Raster;
  camera: Camera | undefined;
}

export const FALLBACK_WIDTH = 64;
export const FALLBACK_HEIGHT = 36;

export function fallbackRaster(): Raster {
  const rgba = new Uint8ClampedArray(FALLBACK_WIDTH * FALLBACK_HEIGHT * 4);
  rgba.fill(128);
  return { width: FALLBACK_WIDTH, height: FALLBACK_HEIGHT, rgba };
}

export function currentShot(shot: RoomShot | undefined) {
  const raster = shot?.raster ?? fallbackRaster();
  return {
    raster,
    camera: shot?.camera ?? nominal(raster.width, raster.height),
  };
}

export function worldOutcome(result: RoomResult, camera: Camera): WorldOutcome {
  if (result.status !== "ok") return { status: result.status };
  const build = buildRoomWorld(parsePly(result.buffer), camera);
  return build ? { build, status: "ready" } : { status: "error" };
}
