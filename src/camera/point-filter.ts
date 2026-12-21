import { inBounds, type DepthFrame } from "../world/point-cloud";
import type { Joint } from "./types";

export const PLANE_MM = 5;
export const EDGE_RATIO = 0.06;
export const HAND_MARGIN = 6;

type Size = { width: number; height: number };

export function aboveKeyboard(p: Joint) {
  return inBounds(p) && p.y > PLANE_MM;
}

function finiteRange(values: ArrayLike<number>) {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    if (!Number.isFinite(v)) continue;
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  return high - low;
}

function at(
  values: ArrayLike<number>,
  { width, height }: Size,
  x: number,
  y: number,
) {
  const cx = Math.min(width - 1, Math.max(0, x));
  const cy = Math.min(height - 1, Math.max(0, y));
  return Number(values[cy * width + cx]);
}

function gradient(values: ArrayLike<number>, size: Size, x: number, y: number) {
  const v = (dx: number, dy: number) => at(values, size, x + dx, y + dy);
  const gx =
    v(1, -1) + 2 * v(1, 0) + v(1, 1) - v(-1, -1) - 2 * v(-1, 0) - v(-1, 1);
  const gy =
    v(-1, 1) + 2 * v(0, 1) + v(1, 1) - v(-1, -1) - 2 * v(0, -1) - v(1, -1);
  return Math.hypot(gx, gy) / 4;
}

export function sobelEdges(
  inverse: ArrayLike<number>,
  size: Size,
  ratio = EDGE_RATIO,
) {
  const edges = new Uint8Array(size.width * size.height);
  const limit = ratio * finiteRange(inverse);
  for (let y = 0; y < size.height; y++)
    for (let x = 0; x < size.width; x++)
      edges[y * size.width + x] = gradient(inverse, size, x, y) > limit ? 1 : 0;
  return edges;
}

function stamp(
  out: Uint8Array,
  { width, height }: Size,
  i: number,
  radius: number,
) {
  const x = i % width;
  const left = Math.max(0, x - radius);
  const right = Math.min(width - 1, x + radius) + 1;
  const y = Math.floor(i / width);
  const top = Math.max(0, y - radius);
  const bottom = Math.min(height - 1, y + radius);
  for (let row = top; row <= bottom; row++)
    out.fill(1, row * width + left, row * width + right);
}

export function dilate(mask: Uint8Array, size: Size, radius: number) {
  const out = new Uint8Array(mask.length);
  mask.forEach((value, i) => {
    if (value) stamp(out, size, i, radius);
  });
  return out;
}

export function keepMask(
  inverse: ArrayLike<number>,
  size: Size,
  hands: Uint8Array,
) {
  const edges = sobelEdges(inverse, size);
  const near = dilate(hands, size, HAND_MARGIN);
  return near.map((value, i) => (value && !edges[i] ? 1 : 0));
}

export function pointFilter(on: boolean, data: DepthFrame, hands: Uint8Array) {
  if (!on) return {};
  return { bounds: aboveKeyboard, keep: keepMask(data.inverse, data, hands) };
}
