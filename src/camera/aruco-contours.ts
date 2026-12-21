import type { Point } from "./types";

export type Image = { gray: Uint8Array; width: number; height: number };
export type Quad = [Point, Point, Point, Point];

const radius = 8;

function thresholdRow(
  image: Image,
  sums: Int32Array,
  mask: Uint8Array,
  y: number,
) {
  const { width, height, gray } = image;
  const top = Math.max(0, y - radius);
  const bottom = Math.min(height, y + radius + 1);
  const offset = y * width;
  let sum = 0;
  for (let x = 0; x < radius; x++) sum += Number(sums[x]);
  for (let x = 0; x < width; x++) {
    const left = Math.max(0, x - radius);
    const right = Math.min(width, x + radius + 1);
    if (x + radius < width) sum += Number(sums[x + radius]);
    if (x > radius) sum -= Number(sums[left - 1]);
    const area = (right - left) * (bottom - top);
    mask[offset + x] = Number((Number(gray[offset + x]) + 12) * area < sum);
  }
}

function threshold(image: Image) {
  const { width, height, gray } = image;
  const mask = new Uint8Array(width * height);
  const sums = new Int32Array(width);
  for (let y = -radius; y < height; y++) {
    if (y + radius < height) accumulate(sums, gray, (y + radius) * width, 1);
    if (y > radius) accumulate(sums, gray, (y - radius - 1) * width, -1);
    if (y >= 0) thresholdRow(image, sums, mask, y);
  }
  return mask;
}

function accumulate(
  sums: Int32Array,
  gray: Uint8Array,
  offset: number,
  sign: number,
) {
  for (let x = 0; x < sums.length; x++)
    sums[x] = Number(sums[x]) + sign * Number(gray[offset + x]);
}

function component(
  mask: Uint8Array,
  queue: Int32Array,
  width: number,
  seed: number,
) {
  let size = 0;
  function visit(i: number) {
    if (mask[i]) {
      mask[i] = 0;
      queue[size++] = i;
    }
  }
  visit(seed);
  for (let j = 0; j < size; j++) {
    const i = Number(queue[j]);
    const x = i % width;
    if (x > 0) visit(i - 1);
    if (x < width - 1) visit(i + 1);
    visit(i - width);
    visit(i + width);
  }
  return queue.subarray(0, size);
}

function center(i: number, width: number): Point {
  return { x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 };
}

function extreme(
  pixels: Int32Array,
  width: number,
  origin: Point,
  score: (dx: number, dy: number) => number,
) {
  let best = -Infinity;
  let index = 0;
  for (const i of pixels) {
    const value = score(
      (i % width) + 0.5 - origin.x,
      Math.floor(i / width) + 0.5 - origin.y,
    );
    if (value > best) {
      index = i;
      best = value;
    }
  }
  return center(index, width);
}

function quad(pixels: Int32Array, width: number): Quad | null {
  const distance = (x: number, y: number) => x * x + y * y;
  const a = extreme(pixels, width, center(Number(pixels[0]), width), distance);
  const c = extreme(pixels, width, a, distance);
  const cross = (x: number, y: number) => x * (c.y - a.y) - y * (c.x - a.x);
  const b = extreme(pixels, width, a, cross);
  const d = extreme(pixels, width, a, (x, y) => -cross(x, y));
  const limit = Math.max(65, distance(c.x - a.x, c.y - a.y) * 0.16);
  if (
    cross(b.x - a.x, b.y - a.y) < limit ||
    cross(a.x - d.x, a.y - d.y) < limit
  )
    return null;
  return [a, b, c, d];
}

export function contours(image: Image) {
  const mask = threshold(image);
  const queue = new Int32Array(mask.length);
  const result: Quad[] = [];
  for (let i = mask.indexOf(1); i >= 0; i = mask.indexOf(1, i + 1)) {
    const pixels = component(mask, queue, image.width, i);
    if (pixels.length < 65) continue;
    const corners = quad(pixels, image.width);
    if (corners) result.push(corners);
  }
  return result;
}
