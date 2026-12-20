export interface Image {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

export interface Sticker {
  x: number;
  y: number;
  pitchClass: number;
}

interface Patch {
  x: number;
  y: number;
  width: number;
  height: number;
  hue: number;
}

function hue(r: number, g: number, b: number) {
  const high = Math.max(r, g, b);
  const range = high - Math.min(r, g, b);
  if (high === r) return (60 * (g - b)) / range;
  if (high === g) return 120 + (60 * (b - r)) / range;
  return 240 + (60 * (r - g)) / range;
}

function pitchClass(angle: number, shift: number) {
  if (angle < -35) return 11;
  if (angle < 80) return warmPitch(angle + shift);
  return coolPitch(angle);
}

function coolPitch(angle: number) {
  if (angle < 173) return 5;
  if (angle < 220) return 7;
  return angle < 243 ? 9 : 11;
}

function warmPitch(angle: number) {
  if (angle < 12) return 0;
  return angle < 39 ? 2 : 4;
}

function channel(image: Image, i: number) {
  return image.data[i] ?? 0;
}

function sample(image: Image) {
  const step = Math.max(1, Math.ceil(image.width / 640));
  const width = Math.floor(image.width / step);
  const height = Math.floor(image.height / step);
  const stride = width + 2;
  const mask = new Uint8Array(stride * (height + 2));
  const offset = Math.floor(step / 2);
  const index = (x: number, y: number) =>
    4 * ((y * step + offset) * image.width + x * step + offset);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = index(x, y);
      const r = channel(image, i),
        g = channel(image, i + 1),
        b = channel(image, i + 2);
      const high = Math.max(r, g, b);
      if (high - Math.min(r, g, b) > Math.max(18, high * 0.2))
        mask[(y + 1) * stride + x + 1] = 1;
    }
  }
  return { mask, stride, index, width, height, step };
}

function flood(
  mask: Uint8Array,
  stride: number,
  queue: Int32Array,
  start: number,
) {
  let size = 1;
  queue[0] = start;
  mask[start] = 0;
  const steps = [1, -1, stride, -stride];
  for (let i = 0; i < size; i++) {
    for (const step of steps) {
      const next = (queue[i] ?? 0) + step;
      if (!mask[next]) continue;
      mask[next] = 0;
      queue[size++] = next;
    }
  }
  return queue.subarray(0, size);
}

function compact(width: number, height: number, count: number) {
  return (
    width >= height * 0.25 &&
    width <= height * 4 &&
    count >= width * height * 0.45
  );
}

function measure(
  image: Image,
  grid: ReturnType<typeof sample>,
  pixels: Int32Array,
) {
  let left = grid.width,
    right = 0,
    top = grid.height,
    bottom = 0;
  let r = 0,
    g = 0,
    b = 0;
  for (const p of pixels) {
    const x = (p % grid.stride) - 1,
      y = Math.floor(p / grid.stride) - 1;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
    const i = grid.index(x, y);
    r += channel(image, i);
    g += channel(image, i + 1);
    b += channel(image, i + 2);
  }
  const width = right - left + 1,
    height = bottom - top + 1;
  if (
    Math.max(width, height) > grid.width * 0.08 ||
    !compact(width, height, pixels.length)
  )
    return;
  return {
    x: left + width / 2,
    y: top + height / 2,
    width,
    height,
    hue: hue(r, g, b),
  };
}

function patches(image: Image, grid: ReturnType<typeof sample>) {
  const { mask, stride, width } = grid;
  const queue = new Int32Array(mask.length);
  const result: Patch[] = [];
  for (let i = mask.indexOf(1); i !== -1; i = mask.indexOf(1, i + 1)) {
    const pixels = flood(mask, stride, queue, i);
    if (
      pixels.length < Math.max(6, (width / 100) ** 2) ||
      pixels.length > (width * 0.08) ** 2
    )
      continue;
    const patch = measure(image, grid, pixels);
    if (patch) result.push(patch);
  }
  return result;
}

function neighbours(a: Patch, b: Patch) {
  const dx = a.x - b.x,
    dy = a.y - b.y;
  const distance = Math.hypot(dx, dy);
  const span = (p: Patch) => Math.hypot(dx * p.width, dy * p.height) / distance;
  const size = (span(a) + span(b)) / 2;
  return (
    distance > size * 0.8 &&
    distance < size * 1.85 &&
    Math.abs(span(a) - span(b)) < size * 0.6
  );
}

function onLine(a: Patch, b: Patch, p: Patch) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const cross = dx * (p.y - a.y) - dy * (p.x - a.x);
  return Math.abs(cross) < 0.5 * Math.hypot(dx * p.height, dy * p.width);
}

function strongestRow<T extends Patch>(points: T[]) {
  let best: T[] = [];
  const stride = Math.ceil(points.length / 16);
  const ends = points.filter((_, i) => i % stride === 0);
  for (const [i, a] of ends.entries()) {
    for (const b of ends.slice(i + 1)) {
      const line = points.filter((p) => onLine(a, b, p));
      if (line.length > best.length) best = line;
    }
  }
  return best;
}

function matched(patches: Patch[], shift: number) {
  const labels = patches.map((p) => ({
    ...p,
    pitchClass: pitchClass(p.hue, shift),
  }));
  let score = 0;
  const row = labels.filter((a) => {
    const before = score;
    for (const b of labels) {
      const gap = Math.abs(a.pitchClass - b.pitchClass);
      if ([1, 2, 11].includes(gap) && neighbours(a, b)) score++;
    }
    return score > before;
  });
  return { row, score };
}

export function detectStickers(image: Image): Sticker[] {
  const grid = sample(image);
  const candidates = patches(image, grid);
  const normal = matched(candidates, 0);
  const backlit = matched(candidates, 16);
  const { row } = normal.score >= backlit.score ? normal : backlit;
  return strongestRow(row)
    .map((p) => ({
      x: 1 - (p.x * grid.step) / image.width,
      y: (p.y * grid.step) / image.height,
      pitchClass: p.pitchClass,
    }))
    .sort((a, b) => a.x - b.x);
}
