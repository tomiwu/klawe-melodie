import { detectStickers, type Image, type Sticker } from "./stickers";
import { keyBand, type KeyBand, type KeyLine } from "./key-band";
import type { Tag } from "./aruco";
import type { Point } from "./types";

const names = ["C#", "D#", "F#", "G#", "A#"];
const steps = [1, 2, 1, 1, 2];
const width = 320;

function sampler(image: Image, vertical: boolean) {
  const scale = (vertical ? image.height : image.width) / width;
  const level = (x: number, y: number) => {
    const across = (vertical ? y : x) * scale;
    const down = (vertical ? x : y) * scale;
    const column = Math.floor(image.width - across);
    const i = 4 * (Math.floor(down) * image.width + column);
    return image.data[i + 1] ?? 0;
  };
  return { scale, level };
}

function rows(image: Image, vertical: boolean) {
  const { scale, level } = sampler(image, vertical);
  const height = Math.round((vertical ? image.width : image.height) / scale);
  return Array.from({ length: height }, (_, y) =>
    Uint8Array.from({ length: width }, (_, x) => level(x + 0.5, y + 0.5)),
  );
}

function dark(row: Uint8Array, x: number) {
  let white = 0;
  for (let k = Math.max(0, x - 11); k <= x + 11; k++)
    white = Math.max(white, row[k] ?? 0);
  return (row[x] ?? 255) < white * 0.67 && white > 85;
}

function centers(row: Uint8Array) {
  const result: number[] = [];
  let start = 0;
  for (let x = 0; x <= width; x++) {
    if (dark(row, x)) continue;
    if (x - start >= 3 && x - start <= 15) result.push((start + x) / 2);
    start = x + 1;
  }
  return result;
}

function stripe(lines: number[][]) {
  const peak = Math.max(...lines.map((line) => line.length));
  let start = 0,
    top = 0,
    bottom = 0;
  lines.forEach((line, y) => {
    if (line.length < Math.max(5, peak * 0.64)) start = y + 1;
    if (y + 1 - start > bottom - top) {
      top = start;
      bottom = y + 1;
    }
  });
  return { top, bottom };
}

function fit(points: Point[], mid: number): KeyLine {
  const avg = (f: (p: Point) => number) =>
    points.reduce((sum, p) => sum + f(p), 0) / points.length;
  const x = avg((p) => p.x),
    y = avg((p) => p.y);
  const lean =
    avg((p) => (p.x - x) * (p.y - y)) / (avg((p) => (p.y - y) ** 2) || 1);
  return { x: x + (mid - y) * lean, lean };
}

function follow(lines: number[][], x: number, mid: number, dir: number) {
  const track: Point[] = [];
  for (let y = mid + dir; lines[y]; y += dir) {
    const next = lines[y]?.find((n) => Math.abs(n - x) < 2.6);
    if (next === undefined) break;
    track.push({ x: next, y });
    x = next;
  }
  return track;
}

function tracks(lines: number[][]) {
  const mid = Math.floor(lines.length / 2);
  return (lines[mid] ?? [])
    .filter((x) => x > 5 && x < width - 5)
    .flatMap((x) => {
      const points = [
        ...follow(lines, x, mid, -1),
        { x, y: mid },
        ...follow(lines, x, mid, 1),
      ];
      return points.length >= lines.length * 0.52 ? [fit(points, mid)] : [];
    });
}

function pattern(keys: KeyLine[]) {
  const gaps = keys.slice(1).map((k, i) => k.x - (keys[i]?.x ?? 0));
  const unit =
    gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length * 0.3)] ?? 1;
  const groups = [1];
  const large = gaps.map((g) => {
    if (g > unit * 1.35) groups.push(1);
    else groups[groups.length - 1] = (groups.at(-1) ?? 0) + 1;
    return g > unit * 1.35;
  });
  const errors = steps.map(
    (_, phase) =>
      large.filter((big, i) => big !== (steps[(phase + i) % 5] === 2)).length,
  );
  const phase = errors.indexOf(Math.min(...errors));
  return {
    groups,
    unit,
    keys: keys.map((key, i) => ({
      ...key,
      note: names[(phase + i) % 5] ?? "",
    })),
  };
}

function intensity(rows: Uint8Array[], x: number, y: number) {
  return rows[y]?.[x] ?? 0;
}
function edge(rows: Uint8Array[], x: number, from: number, to: number) {
  let best = from,
    peak = 0;
  for (let y = Math.max(1, from); y <= Math.min(rows.length - 1, to); y++) {
    let sum = 0;
    for (let i = x - 20; i < x + 20; i++)
      sum += intensity(rows, i, y) - intensity(rows, i, y - 1);
    if (Math.abs(sum) > peak) {
      peak = Math.abs(sum);
      best = y;
    }
  }
  return { x, y: best };
}

function boundary(image: Uint8Array[], from: number, to: number) {
  const line = fit(
    [24, 92, 160, 228, 296].map((x) => {
      const p = edge(image, x, from, to);
      return { x: p.y, y: x };
    }),
    160,
  );
  return [0, width].map((x) => ({ x, y: line.x + (x - 160) * line.lean }));
}

interface Placement {
  found: boolean;
  top: number;
  bottom: number;
  height: number;
  tilt: number;
  offset: number;
  count: number;
  unit: number;
}
export function guidance(p: Placement) {
  const issues = [
    [!p.found, "missing"],
    [p.bottom >= p.height * 0.98, "raise"],
    [p.bottom < p.height * 0.4, "lower"],
    [Math.abs(p.tilt) > 0.12, "straight"],
    [p.offset < -0.23, "left"],
    [p.offset > 0.23, "right"],
    [p.count < 9, "away"],
    [p.unit < 6, "closer"],
    [p.bottom - p.top < p.height * 0.06, "angle"],
  ] as const;
  return issues.find(([issue]) => issue)?.[1] ?? "good";
}

function plausible(size: number, count: number, groups: number[]) {
  return size >= 5 && count >= 5 && groups.some((n) => [2, 3].includes(n));
}
function scan(image: Image, vertical: boolean) {
  const pixels = rows(image, vertical),
    height = pixels.length;
  const lines = pixels.map(centers);
  const band = stripe(lines);
  const size = band.bottom - band.top;
  const { keys, groups, unit } = pattern(
    tracks(lines.slice(band.top, band.bottom)),
  );
  const found = plausible(size, keys.length, groups);
  const front = boundary(
    pixels,
    band.top - Math.round(size * 0.65),
    band.top - 2,
  );
  const back = boundary(pixels, band.bottom - 3, band.bottom + 3);
  const top = front.reduce((s, p) => s + p.y / 2, 0);
  const bottom = back.reduce((s, p) => s + p.y / 2, 0);
  const tilt = ((back[1]?.y ?? 0) - bottom) / 160;
  const perspective = found
    ? fit(
        keys.map((k) => ({ x: k.lean, y: k.x })),
        160,
      )
    : { x: 0, lean: 0 };
  const offset = -perspective.x / (perspective.lean || 1) / width;
  const placement = {
    found,
    top,
    bottom,
    height,
    tilt,
    offset,
    count: keys.length,
    unit,
  };
  return {
    ...placement,
    vertical,
    width,
    groups,
    keys,
    mid: Math.floor((band.top + band.bottom) / 2),
    angle: Math.atan(perspective.lean * width),
    corners: found ? [...front, ...back.reverse()] : [],
    guidance: guidance(placement),
  } as const;
}

function bounds(
  image: Image,
  { found, vertical, keys, mid, unit, top, bottom }: ReturnType<typeof scan>,
): Partial<KeyBand> {
  if (!found) return {};
  const { scale, level } = sampler(image, vertical);
  const step = Math.min(1, 1 / scale);
  const size = bottom - top;
  return keyBand(level, { keys, mid, size, unit, center: width / 2, step });
}

export function detectKeyboard(image: Image) {
  const horizontal = scan(image, false);
  const vertical = !horizontal.found && scan(image, true);
  const band =
    vertical && vertical.found && vertical.groups.includes(3)
      ? vertical
      : horizontal;
  return {
    ...band,
    ...bounds(image, band),
    stickers: detectStickers(image),
  };
}

export type Detection = Omit<
  ReturnType<typeof detectKeyboard>,
  "stickers" | "vertical"
> & {
  vertical?: boolean;
  stickers?: Sticker[];
  tags?: Tag[];
};

export function hasKeyboard(d: Detection | null) {
  return d?.found || (d?.stickers?.length ?? 0) >= 4;
}

export function imagePoint(d: Detection, p: Point, reflected = false) {
  const u = p.x / d.width,
    v = p.y / d.height;
  const x = d.vertical ? v : u;
  return { x: reflected ? 1 - x : x, y: d.vertical ? u : v };
}
