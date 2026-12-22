import type { Point } from "./types";

export type Level = (x: number, y: number) => number;

export interface KeyLine {
  x: number;
  lean: number;
}

export interface KeyBand {
  bandTop: number;
  bandBottom: number;
  bandTilts: [number, number];
}

interface Scan {
  keys: readonly KeyLine[];
  mid: number;
  size: number;
  unit: number;
  center: number;
  step: number;
}

const gapRatio = 0.42;
const tolerance = 0.5;
const minimum = 5;

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const half = (sorted.length - 1) / 2;
  const low = sorted[Math.floor(half)] ?? NaN;
  return (low + (sorted[Math.ceil(half)] ?? NaN)) / 2;
}

function contrast(level: Level, key: KeyLine, { mid, unit }: Scan) {
  const gap = unit * gapRatio;
  return (y: number) => {
    const x = key.x + key.lean * (y - 0.5 - mid);
    const dark = (level(x - 1, y) + level(x, y) + level(x + 1, y)) / 3;
    return (level(x - gap, y) + level(x + gap, y)) / 2 - dark;
  };
}

function crossing(signal: (y: number) => number, scan: Scan, sign: number) {
  const start = scan.mid + 0.5;
  let previous = signal(start);
  const half = previous / 2;
  for (let d = scan.step; d <= scan.size; d += scan.step) {
    const value = signal(start + sign * d);
    if (value < half) {
      const back = (half - value) / (previous - value);
      return start + sign * (d - scan.step * back);
    }
    previous = value;
  }
}

function edges(level: Level, scan: Scan, sign: number): Point[] {
  return scan.keys.flatMap((key) => {
    const y = crossing(contrast(level, key, scan), scan, sign);
    if (y === undefined) return [];
    return [{ x: key.x + key.lean * (y - 0.5 - scan.mid) - scan.center, y }];
  });
}

function robustLine(points: Point[]) {
  const slopes = points.flatMap((a) =>
    points.filter((b) => b.x > a.x).map((b) => (b.y - a.y) / (b.x - a.x)),
  );
  const tilt = median(slopes);
  return { tilt, y: median(points.map((p) => p.y - tilt * p.x)) };
}

function mean(points: Point[], value: (p: Point) => number) {
  return points.reduce((sum, p) => sum + value(p), 0) / points.length;
}

function edgeLine(points: Point[]) {
  const rough = robustLine(points);
  const near = points.filter(
    (p) => Math.abs(p.y - rough.y - rough.tilt * p.x) <= tolerance,
  );
  if (near.length < minimum) return;
  const x = mean(near, (p) => p.x);
  const y = mean(near, (p) => p.y);
  const tilt =
    mean(near, (p) => (p.x - x) * (p.y - y)) /
    mean(near, (p) => (p.x - x) ** 2);
  return { tilt, y: y - tilt * x };
}

export function keyBand(level: Level, scan: Scan): Partial<KeyBand> {
  const top = edgeLine(edges(level, scan, -1));
  const bottom = edgeLine(edges(level, scan, 1));
  if (!top || !bottom) return {};
  return {
    bandTop: top.y,
    bandBottom: bottom.y,
    bandTilts: [top.tilt, bottom.tilt],
  };
}
