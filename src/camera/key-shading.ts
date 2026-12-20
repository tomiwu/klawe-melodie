import type { Mask, Pixels } from "./pixels";
import { clamp, luma, sameSize } from "./pixels";

const SATURATION = 0.2;
const TOP_BAND = 0.25;
const SIDE_BAND = 0.15;

export interface KeyBox {
  readonly pitch: number;
  readonly black: boolean;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

type Rect = { x0: number; y0: number; x1: number; y1: number };
type Sum = { total: number; count: number };

export function strips(box: KeyBox): Rect[] {
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  return [
    { ...box, y1: box.y0 + h * TOP_BAND },
    { ...box, x1: box.x0 + w * SIDE_BAND },
    { ...box, x0: box.x1 - w * SIDE_BAND },
  ];
}

function gather(
  current: Pixels,
  reference: Pixels,
  mask: Mask | undefined,
  rect: Rect,
  sum: Sum,
) {
  const { width, height } = current;
  const x1 = Math.min(width, Math.ceil(rect.x1 * width));
  const y1 = Math.min(height, Math.ceil(rect.y1 * height));
  for (let y = Math.max(0, Math.floor(rect.y0 * height)); y < y1; y++)
    for (let x = Math.max(0, Math.floor(rect.x0 * width)); x < x1; x++)
      sample(current, reference, mask, y * width + x, sum);
}

function sample(
  current: Pixels,
  reference: Pixels,
  mask: Mask | undefined,
  index: number,
  sum: Sum,
) {
  const base = luma(reference, index);
  if (mask?.data[index] === 1 || base <= 1) return;
  sum.total += (base - luma(current, index)) / base;
  sum.count++;
}

export function depression(
  current: Pixels,
  reference: Pixels,
  box: KeyBox,
  mask?: Mask,
): number | undefined {
  if (!sameSize(current, reference)) return undefined;
  const sum: Sum = { total: 0, count: 0 };
  for (const rect of strips(box)) gather(current, reference, mask, rect, sum);
  if (!sum.count) return undefined;
  return clamp(sum.total / sum.count / SATURATION, 0, 1);
}

export function keyShading(
  current: Pixels,
  reference: Pixels,
  boxes: readonly KeyBox[],
  mask?: Mask,
) {
  const result = new Map<number, number>();
  for (const box of boxes) {
    const value = depression(current, reference, box, mask);
    if (value !== undefined) result.set(box.pitch, value);
  }
  return result;
}
