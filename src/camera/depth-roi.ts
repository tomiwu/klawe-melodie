import type { DepthFrame, PixelRect, Raster } from "../world/point-cloud";
import type { HandFrame, Point } from "./types";

export type RefreshMode = "auto" | "full";
export type NormalizedRoi = Point & { width: number; height: number };
export type DepthPass = { rect?: PixelRect };

type Bounds = { left: number; top: number; right: number; bottom: number };

function bounds(): Bounds {
  return { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
}

function include(box: Bounds, x: number, y: number, margin: number) {
  box.left = Math.min(box.left, x - margin);
  box.top = Math.min(box.top, y - margin);
  box.right = Math.max(box.right, x + margin);
  box.bottom = Math.max(box.bottom, y + margin);
}

function includeHands(box: Bounds, raster: Raster, hands: HandFrame["hands"]) {
  const { width, height } = raster;
  const margin = Math.max(6, height * 0.08);
  for (const hand of hands) {
    const points = hand.image ?? hand.tips;
    for (const { x, y } of points) include(box, x * width, y * height, margin);
    const arm = forearm(points);
    if (arm) include(box, arm.x * width, arm.y * height, margin);
  }
}

function forearm(points: readonly Point[]) {
  const wrist = points[0];
  const palm = points[9];
  if (!wrist || !palm) return;
  return { x: 2 * wrist.x - palm.x, y: 2 * wrist.y - palm.y };
}

function luma(rgba: Uint8ClampedArray, i: number) {
  const red = Number(rgba[i]);
  const green = Number(rgba[i + 1]);
  const blue = Number(rgba[i + 2]);
  return (red + 2 * green + blue) >> 2;
}

function motion(box: Bounds, frame: Raster, previous?: Uint8Array) {
  const { width, height, rgba } = frame;
  const stride = 3;
  const columns = Math.ceil(width / stride);
  const count = columns * Math.ceil(height / stride);
  const next = previous?.length === count ? previous : new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const x = (i % columns) * stride;
    const y = Math.floor(i / columns) * stride;
    const value = luma(rgba, 4 * (y * width + x));
    const change = value - (previous?.[i] ?? value);
    if (Math.abs(change) > 24) include(box, x, y, 3 * stride);
    next[i] = value;
  }
  return next;
}

function span(low: number, high: number, limit: number) {
  const first = Math.floor(low);
  const last = Math.ceil(high);
  const size = Math.min(limit, Math.max(42, last - first));
  const start = Math.floor((first + last - size) / 2);
  return { start: Math.max(0, Math.min(start, limit - size)), size };
}

function region(box: Bounds, { width, height }: Raster): PixelRect | undefined {
  if (!(box.left <= box.right)) return;
  const x = span(box.left, box.right, width);
  const y = span(box.top, box.bottom, height);
  return { left: x.start, top: y.start, width: x.size, height: y.size };
}

export function normalizedRoi(rect: PixelRect, frame: Raster): NormalizedRoi {
  return {
    x: rect.left / frame.width,
    y: rect.top / frame.height,
    width: rect.width / frame.width,
    height: rect.height / frame.height,
  };
}

function select(raster: Raster, box: Bounds, adaptive: boolean) {
  if (!adaptive) return { interval: 180 };
  const rect = region(box, raster);
  if (!rect) return { interval: 1500 };
  if (rect.width * rect.height > raster.width * raster.height * 0.75)
    return { interval: 180 };
  return { interval: 60, rect };
}

export function depthScheduler(initialMode: RefreshMode = "auto") {
  let mode = initialMode;
  let supportsCrop = true;
  let last = -Infinity;
  let full = -Infinity;
  let previous: Uint8Array | undefined;
  let active = bounds();
  function reset() {
    supportsCrop = true;
    last = full = -Infinity;
    previous = undefined;
    active = bounds();
  }
  function observe(raster: Raster) {
    if (mode === "auto" && supportsCrop)
      previous = motion(active, raster, previous);
  }
  function adaptive(atMs: number, learned: boolean) {
    return mode === "auto" && supportsCrop && learned && atMs - full < 5000;
  }
  function next(
    raster: Raster,
    frame: HandFrame,
    learned: boolean,
  ): DepthPass | undefined {
    const ready = adaptive(frame.atMs, learned);
    if (ready) includeHands(active, raster, frame.hands);
    const { interval, rect } = select(raster, active, ready);
    if (frame.atMs - last < interval) return;
    last = frame.atMs;
    if (!rect) full = last;
    active = bounds();
    return { rect };
  }
  function setRefreshMode(next: RefreshMode) {
    if (mode === next) return;
    mode = next;
    reset();
  }
  function rejectCrop() {
    supportsCrop = false;
    full = last;
  }
  return {
    reset,
    observe,
    next,
    rejectCrop,
    setRefreshMode,
    refreshMode: () => mode,
  };
}

export function cropRaster(frame: Raster, rect: PixelRect): Raster {
  const { left, top, width, height } = rect;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = 4 * ((top + y) * frame.width + left);
    rgba.set(frame.rgba.subarray(start, start + 4 * width), 4 * y * width);
  }
  return { width, height, rgba };
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
}

function alignment(base: number[], crop: number[]) {
  const x = median([...crop]);
  const y = median([...base]);
  const slopes = crop.flatMap((value, i) => {
    const delta = value - x;
    return Math.abs(delta) > 1e-5 ? [(Number(base[i]) - y) / delta] : [];
  });
  const scale =
    slopes.length < 3 ? 1 : Math.max(0.25, Math.min(4, median(slopes)));
  const shift = median(crop.map((value, i) => Number(base[i]) - scale * value));
  return (value: number) => scale * value + shift;
}

function border(
  base: DepthFrame,
  crop: Float32Array,
  rect: PixelRect,
  mask: Uint8Array,
) {
  const source: number[] = [];
  const target: number[] = [];
  const { left, top, width, height } = rect;
  function sample(x: number, y: number) {
    const i = (top + y) * base.width + left + x;
    const a = Number(base.inverse[i]);
    const b = Number(crop[y * width + x]);
    if (mask[i] || !Number.isFinite(a + b)) return;
    target.push(a);
    source.push(b);
  }
  for (let x = 0; x < width; x++) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    sample(0, y);
    sample(width - 1, y);
  }
  return alignment(target, source);
}

function blend(old: number, value: number, edge: number, hand: number) {
  if (!Number.isFinite(value)) return old;
  if (hand || !Number.isFinite(old)) return value;
  return old + (value - old) * Math.min(1, edge / 3);
}

export function mergeDepth(
  base: DepthFrame,
  rect: PixelRect,
  crop: DepthFrame,
  mask: Uint8Array,
): DepthFrame {
  const align = border(base, crop.inverse, rect, mask);
  const inverse = base.inverse.slice();
  const rgba = base.rgba.slice();
  const { left, top, width, height } = rect;
  for (let y = 0; y < height; y++) {
    const start = (top + y) * base.width + left;
    const row = y * width;
    rgba.set(crop.rgba.subarray(4 * row, 4 * (row + width)), start * 4);
    for (let x = 0; x < width; x++) {
      const value = align(Number(crop.inverse[row + x]));
      const edge = Math.min(x, y, width - 1 - x, height - 1 - y);
      const i = start + x;
      inverse[i] = blend(Number(inverse[i]), value, edge, Number(mask[i]));
    }
  }
  return { width: base.width, height: base.height, inverse, rgba };
}
