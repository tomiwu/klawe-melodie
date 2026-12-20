import type { Raster } from "../world/point-cloud";
import type { HandFrame, Point } from "./types";

type Size = Pick<Raster, "width" | "height">;

function cover(
  mask: Uint8Array,
  { width, height }: Size,
  points: Point[],
  margin: number,
) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const left = Math.max(0, Math.floor(Math.min(...xs) - margin));
  const right = Math.min(width, Math.ceil(Math.max(...xs) + margin));
  const top = Math.max(0, Math.floor(Math.min(...ys) - margin));
  const bottom = Math.min(height, Math.ceil(Math.max(...ys) + margin));
  if (right <= left) return;
  for (let y = top; y < bottom; y++)
    mask.fill(1, y * width + left, y * width + right);
}

function arm(mask: Uint8Array, size: Size, wrist: Point, palm: Point) {
  const dx = wrist.x - palm.x;
  const dy = wrist.y - palm.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const radius = Math.max(3, length * 0.65);
  const reach = Math.hypot(size.width, size.height);
  for (let d = 0; d < reach; d += radius / 2) {
    const x = wrist.x + (dx * d) / length;
    const y = wrist.y + (dy * d) / length;
    cover(mask, size, [{ x, y }], radius);
  }
}

export function handMask(size: Size, hands: HandFrame["hands"]) {
  const mask = new Uint8Array(size.width * size.height);
  for (const hand of hands) {
    const points = (hand.image ?? hand.tips).map((p) => ({
      x: p.x * size.width,
      y: p.y * size.height,
    }));
    cover(mask, size, points, 3);
    const wrist = points[0];
    const palm = points[9];
    if (wrist && palm) arm(mask, size, wrist, palm);
  }
  return mask;
}
