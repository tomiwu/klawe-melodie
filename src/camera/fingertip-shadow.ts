import type { Pixels } from "./pixels";
import { clamp, luma, sameSize, within } from "./pixels";
import type { Point } from "./types";

const RADII = [1, 2, 3, 4, 5, 6] as const;
const DIRECTIONS = 8;
const MIN_DARKENING = 0.1;
const MIN_CONTRAST = 0.04;
const MAX_MM = 45;

export interface ShadowProbe {
  readonly current: Pixels;
  readonly reference: Pixels;
  readonly tip: Point;
  readonly pxPerMm: number;
}

function darkening(probe: ShadowProbe, x: number, y: number) {
  const { current, reference } = probe;
  const px = Math.round(x);
  const py = Math.round(y);
  if (!within(current, px, py)) return 0;
  const base = luma(reference, py * current.width + px);
  if (base <= 1) return 0;
  return Math.max(0, (base - luma(current, py * current.width + px)) / base);
}

function ring(probe: ShadowProbe, radius: number) {
  const cx = probe.tip.x * probe.current.width;
  const cy = probe.tip.y * probe.current.height;
  let sum = 0;
  for (let k = 0; k < DIRECTIONS; k++) {
    const angle = (2 * Math.PI * k) / DIRECTIONS;
    sum += darkening(
      probe,
      cx + radius * Math.cos(angle),
      cy + radius * Math.sin(angle),
    );
  }
  return sum / DIRECTIONS;
}

function band(levels: readonly number[]) {
  const peak = Math.max(...levels);
  const outer = levels.at(-1) ?? 0;
  if (peak < MIN_DARKENING || peak - outer < MIN_CONTRAST) return undefined;
  return levels.indexOf(peak);
}

export function shadowHeight(probe: ShadowProbe): number | undefined {
  if (!sameSize(probe.current, probe.reference) || probe.pxPerMm <= 0)
    return undefined;
  const at = band(RADII.map((r) => ring(probe, r)));
  if (at === undefined) return undefined;
  return clamp((RADII[at] ?? 0) / probe.pxPerMm, 0, MAX_MM);
}
