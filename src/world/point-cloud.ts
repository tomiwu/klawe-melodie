import type { Joint, Point } from "../camera/types";
import { backProject, project, ray, type Camera } from "./camera";
import { board, pitchMm } from "./keys";

export interface Raster {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface DepthFrame extends Raster {
  inverse: Float32Array;
}

export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function eachPixel(
  frame: Pick<Raster, "width" | "height">,
  visit: (i: number) => void,
  rect?: PixelRect,
) {
  const { left, top, width, height } = rect ?? { ...frame, left: 0, top: 0 };
  for (let y = top; y < top + height; y++) {
    const start = y * frame.width + left;
    for (let i = start; i < start + width; i++) visit(i);
  }
}

export interface PointCloud {
  positionsMm: Float32Array;
  rgb: Uint8Array;
  heightAt: (uv: Point) => number | undefined;
  surfaceAt?: (uv: Point) => number | undefined;
  nearestHand?: (pointMm: Joint) => Joint | undefined;
}

export interface PixelCloud extends PointCloud {
  width: number;
  height: number;
  offsets: Int32Array;
  rect?: PixelRect;
}

function index(frame: Raster, uv: Point) {
  const x = Math.floor(uv.x * frame.width);
  const y = Math.floor(uv.y * frame.height);
  if (x < 0 || x >= frame.width || y < 0 || y >= frame.height) return -1;
  return y * frame.width + x;
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? NaN;
}

const anchors = board().flatMap((key) => {
  const { y, z } = key.top[0] as Joint;
  const rows = key.black ? [0.3, 0.7] : [0.09, 0.32, 0.65, 0.91];
  return rows.map((row) => ({ x: key.x, y, z: z - row * key.depth }));
});

function pixel(camera: Camera, frame: Raster, i: number) {
  return {
    x: (((i % frame.width) + 0.5) * camera.width) / frame.width,
    y: ((Math.floor(i / frame.width) + 0.5) * camera.height) / frame.height,
  };
}

function inside(rect: PixelRect | undefined, frame: Raster, at: number) {
  if (!rect) return true;
  const x = at % frame.width;
  const y = Math.floor(at / frame.width);
  return (
    x >= rect.left &&
    x < rect.left + rect.width &&
    y >= rect.top &&
    y < rect.top + rect.height
  );
}

function samples(
  camera: Camera,
  frame: DepthFrame,
  mask?: Uint8Array,
  rect?: PixelRect,
) {
  const seen = new Set<number>();
  return anchors.flatMap((p) => {
    const { x, y, depth } = project(camera, p);
    if (!(depth > 0)) return [];
    const at = index(frame, { x: x / camera.width, y: y / camera.height });
    if (at < 0 || seen.has(at) || mask?.[at] || !inside(rect, frame, at))
      return [];
    seen.add(at);
    const value = Number(frame.inverse[at]);
    if (!Number.isFinite(value)) return [];
    const uv = pixel(camera, frame, at);
    const q = 1 / project(camera, backProject(camera, uv, p.y)).depth;
    if (!(q > 0)) return [];
    return [{ q, value, height: p.y, weight: Math.abs(ray(camera, uv).y) }];
  });
}

type Samples = ReturnType<typeof samples>;
type Weighted = { value: number; weight: number };

export function weightedMedian(items: Weighted[]) {
  const sorted = items.toSorted((a, b) => a.value - b.value);
  const half = sorted.reduce((sum, item) => sum + item.weight, 0) / 2;
  let total = 0;
  for (const item of sorted) {
    total += item.weight;
    if (total >= half) return item.value;
  }
  return NaN;
}

function robustGain(pairs: Samples, spread: number) {
  const slopes: Weighted[] = [];
  for (const a of pairs) {
    for (const b of pairs) {
      if (b.q - a.q > spread * a.q)
        slopes.push({
          value: (b.value - a.value) / (b.q - a.q),
          weight: Math.min(a.weight, b.weight),
        });
    }
  }
  if (slopes.length < Math.min(10, pairs.length)) return NaN;
  return weightedMedian(slopes);
}

function shallowGain(pairs: Samples, distance: number) {
  const white = pairs.filter((p) => p.height === 0);
  const slope = robustGain(white, 0.001);
  const measured = slope > 0 ? slope : robustGain(pairs, 0.003);
  const level = Math.abs(median(pairs.map((p) => p.value)));
  const scale = level * distance;
  if (measured >= scale / 4 && measured <= scale * 4) return measured;
  return scale;
}

function estimateGain(pairs: Samples) {
  const depths = pairs.map((p) => 1 / p.q);
  const distance = median(depths);
  const spread = Math.max(...depths) - Math.min(...depths);
  if (spread < 0.04 * distance) return shallowGain(pairs, distance);
  return robustGain(pairs, 0.01);
}

export const strictErrorMm = 15;
export const relaxedErrorMm = 2.5 * pitchMm;

function misfit(p: Samples[number], gain: number, bias: number) {
  return Math.abs(gain / (p.value - bias) - 1 / p.q);
}

function affine(pairs: Samples) {
  if (pairs.length < 5) return;
  const gain = estimateGain(pairs);
  if (!(gain > 0)) return;
  const bias = weightedMedian(
    pairs.map((p) => ({ value: p.value - gain * p.q, weight: p.weight })),
  );
  const error = weightedMedian(
    pairs.map((p) => ({ value: misfit(p, gain, bias), weight: p.weight })),
  );
  return { gain, bias, error, pairs };
}

type Fit = NonNullable<ReturnType<typeof affine>>;

function refit({ pairs, gain, bias }: Fit) {
  const kept = pairs.filter((p) => misfit(p, gain, bias) < strictErrorMm);
  return kept.length < pairs.length ? affine(kept) : undefined;
}

function accepted(fit: Fit) {
  if (fit.error < strictErrorMm) return fit;
  const tight = refit(fit);
  if (tight && tight.error < strictErrorMm) return tight;
  return fit.error < relaxedErrorMm ? fit : undefined;
}

function calibrate(
  camera: Camera,
  frame: DepthFrame,
  mask?: Uint8Array,
  rect?: PixelRect,
) {
  const first = affine(samples(camera, frame, mask, rect));
  const fit = first && accepted(first);
  if (!fit) return;
  return (value: number) => fit.gain / (value - fit.bias);
}

function projection(camera: Camera, frame: DepthFrame) {
  const forward = ray(camera, { x: camera.width / 2, y: camera.height / 2 });
  const c = camera.center;
  return (i: number, depth: number): Joint => {
    const d = ray(camera, pixel(camera, frame, i));
    const t = depth / (forward.x * d.x + forward.y * d.y + forward.z * d.z);
    return { x: c.x + t * d.x, y: c.y + t * d.y, z: c.z + t * d.z };
  };
}

function inBounds(p: Joint) {
  return (
    Math.abs(p.x) <= 1200 &&
    p.z >= -1200 &&
    p.z <= 900 &&
    p.y >= -350 &&
    p.y <= 900
  );
}

function handSurface(
  frame: Raster,
  offsets: Int32Array,
  positions: Float32Array,
  mask?: Uint8Array,
) {
  return (uv: Point) => {
    const heights: number[] = [];
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++) {
        const i = index(frame, {
          x: uv.x + x / frame.width,
          y: uv.y + y / frame.height,
        });
        if (mask && !mask[i]) continue;
        const offset = offsets[i] ?? -1;
        if (offset < 0) continue;
        const h = Number(positions[offset + 1]);
        if (h > (mask ? 2 : 13) && h < 240) heights.push(h);
      }
    if (heights.length >= 3) return median(heights);
  };
}

export function handPoints() {
  const radius = 32;
  const stride = 128;
  const cells = new Map<number, Joint[]>();
  const cell = (p: Joint) =>
    Math.floor(p.x / radius) + stride * Math.floor(p.z / radius);
  const neighbors = [-stride, 0, stride].flatMap((row) => [
    row - 1,
    row,
    row + 1,
  ]);
  function add(p: Joint) {
    if (p.y <= 2 || p.y >= 240) return;
    const key = cell(p);
    const points = cells.get(key) ?? [];
    points.push(p);
    cells.set(key, points);
  }
  function nearestHand(p: Joint) {
    let best = radius ** 2;
    let nearest: Joint | undefined;
    const key = cell(p);
    for (const delta of neighbors)
      for (const q of cells.get(key + delta) ?? []) {
        const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2;
        if (d >= best) continue;
        best = d;
        nearest = q;
      }
    return nearest;
  }
  return { add, nearestHand };
}

export function pointCloud(
  camera: Camera,
  frame: DepthFrame,
  mask?: Uint8Array,
  crop?: { rect: PixelRect; depthOf: (value: number) => number },
  bounds: (p: Joint) => boolean = inBounds,
) {
  const size = frame.width * frame.height;
  if (frame.inverse.length !== size || frame.rgba.length !== 4 * size) return;
  const depthOf = calibrate(camera, frame, mask, crop?.rect) ?? crop?.depthOf;
  if (!depthOf) return;
  return projectCloud(camera, frame, depthOf, mask, crop?.rect, bounds);
}

function projectCloud(
  camera: Camera,
  frame: DepthFrame,
  depthOf: (value: number) => number,
  mask?: Uint8Array,
  rect?: PixelRect,
  bounds: (p: Joint) => boolean = inBounds,
): PixelCloud & { depthOf: typeof depthOf } {
  const point = projection(camera, frame);
  const area = rect ?? frame;
  const positions = new Float32Array(area.width * area.height * 3);
  const colors = new Uint8Array(positions.length);
  const offsets = new Int32Array(frame.width * frame.height).fill(-1);
  const hands = handPoints();
  let count = 0;
  function add(i: number) {
    const depth = depthOf(Number(frame.inverse[i]));
    if (!(depth > 0)) return;
    const p = point(i, depth);
    if (!bounds(p)) return;
    if (mask?.[i]) hands.add(p);
    offsets[i] = count;
    positions.set([p.x, p.y, p.z], count);
    colors.set(frame.rgba.subarray(i * 4, i * 4 + 3), count);
    count += 3;
  }
  eachPixel(frame, add, rect);
  return {
    rect,
    depthOf,
    width: frame.width,
    height: frame.height,
    offsets,
    positionsMm: positions.subarray(0, count),
    rgb: colors.subarray(0, count),
    surfaceAt: handSurface(frame, offsets, positions, mask),
    nearestHand: mask && hands.nearestHand,
    heightAt(uv) {
      const offset = offsets[index(frame, uv)] ?? -1;
      return offset < 0 ? undefined : positions[offset + 1];
    },
  };
}

export function palmColor(frame: Raster, image: readonly Point[]) {
  const wrist = image[0];
  if (!wrist) return;
  const samples = [5, 9, 13, 17].flatMap((i) => {
    const joint = image[i];
    if (!joint) return [];
    const at = index(frame, {
      x: (wrist.x + joint.x) / 2,
      y: (wrist.y + joint.y) / 2,
    });
    return at < 0 ? [] : [at * 4];
  });
  if (samples.length < 3) return;
  const channel = (c: number) =>
    median(samples.map((i) => frame.rgba[i + c] as number));
  return (channel(0) << 16) + (channel(1) << 8) + channel(2);
}
