import type { Detection } from "./detect";
import type { HandFrame } from "./types";
import { keyX } from "../hand/layout";
import { nearest } from "../hands3d/press";
import type { KeyboardMap } from "../hands3d/retarget";

export function driftMonitor() {
  const misses: boolean[] = [];
  return (pitch: number, frame: HandFrame | null, map: KeyboardMap) => {
    const x = keyX(pitch);
    const tip = x === null ? undefined : nearest(frame, map, x);
    if (tip) misses.push(tip.distance > 1.3);
    if (misses.length > 5) misses.shift();
    return misses.filter(Boolean).length >= 3;
  };
}

export function moved(base: Detection, current: Detection) {
  const vertical = Math.abs(base.mid - current.mid) / current.height;
  const lateral = Math.abs(base.offset - current.offset);
  const zoom = Math.abs(base.unit / current.unit - 1);
  return vertical > 0.06 || lateral > 0.1 || zoom > 0.15;
}
