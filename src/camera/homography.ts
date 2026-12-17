import type { Point } from "./types";

type Row = [number, number, number];
export type Homography = [Row, Row, Row];
export type Pair = {
  point: Point;
  x: number;
  z: number;
  weight?: number;
  constrainDepth?: boolean;
};

function dot([a, b, c]: Row, p: Point) {
  return a * p.x + b * p.y + c;
}

export function project([u, v, w]: Homography, point: Point) {
  const d = dot(w, point);
  return { x: dot(u, point) / d, z: dot(v, point) / d };
}

function subtract(a: Row, b: Row, k: number): Row {
  return [a[0] - k * b[0], a[1] - k * b[1], a[2] - k * b[2]];
}

export function unproject([u, v, w]: Homography, x: number, z: number): Point {
  const [a, b, c] = subtract(u, w, x);
  const [d, e, f] = subtract(v, w, z);
  const det = a * e - b * d;
  return { x: (b * f - c * e) / det, y: (c * d - a * f) / det };
}

export function align(h: Homography, origin: number, step: number): Homography {
  const [a, b, c] = subtract(h[0], h[2], origin);
  return [[a / step, b / step, c / step], h[1], h[2]];
}

function eliminate(row: Float64Array, incoming: number[], i: number) {
  const a = Number(row[i]),
    b = Number(incoming[i]);
  if (!b) return;
  const norm = Math.hypot(a, b);
  for (let j = i; j < row.length; j++) {
    const x = Number(row[j]),
      y = Number(incoming[j]);
    row[j] = (a * x + b * y) / norm;
    incoming[j] = (a * y - b * x) / norm;
  }
}

function solve(rows: Float64Array[]) {
  const solution = new Float64Array(8);
  for (const [i, row] of Array.from(rows.entries()).reverse()) {
    const pivot = Number(row[i]);
    if (Math.abs(pivot) < 1e-9) return null;
    let value = Number(row[8]);
    for (let j = i + 1; j < 8; j++)
      value -= Number(row[j]) * Number(solution[j]);
    solution[i] = value / pivot;
  }
  const line = (i: number): Row => [
    Number(solution[i]),
    Number(solution[i + 1]),
    Number(solution[i + 2]),
  ];
  return [
    line(0),
    line(3),
    [Number(solution[6]), Number(solution[7]), 1],
  ] satisfies Homography;
}

function equations(pairs: Pair[], origin: Point) {
  const rows = Array.from({ length: 8 }, () => new Float64Array(9));
  for (const { point, x, z, weight = 1, constrainDepth = true } of pairs) {
    const a = Math.sqrt(weight),
      u = (point.x - origin.x) * a,
      v = (point.y - origin.y) * a;
    const pitch = [u, v, a, 0, 0, 0, -x * u, -x * v, x * a];
    const depth = [0, 0, 0, u, v, a, -z * u, -z * v, z * a];
    for (const [i, row] of rows.entries()) {
      eliminate(row, pitch, i);
      if (constrainDepth) eliminate(row, depth, i);
    }
  }
  return rows;
}

function fraction(a: Homography, b: Homography, point: Point, limit: number) {
  const p = project(a, point),
    q = project(b, point);
  const delta = Math.hypot(p.x - q.x, p.z - q.z);
  if (delta <= limit) return 1;
  const start = dot(a[2], point),
    end = dot(b[2], point);
  if (start * end <= 0) return 0;
  return (limit * start) / (limit * start + (delta - limit) * end);
}

export function bounded(
  a: Homography,
  b: Homography,
  probes: Pair[],
  limit: number,
): Homography {
  const t = Math.min(
    ...probes.map(({ point }) => fraction(a, b, point, limit)),
  );
  if (!Number.isFinite(t) || t <= 0) return a;
  if (t >= 1) return b;
  const mix = (u: Row, v: Row): Row => [
    u[0] + t * (v[0] - u[0]),
    u[1] + t * (v[1] - u[1]),
    u[2] + t * (v[2] - u[2]),
  ];
  return [mix(a[0], b[0]), mix(a[1], b[1]), mix(a[2], b[2])];
}

export function fit(pairs: Pair[]): Homography | null {
  const first = pairs[0];
  if (!first) return null;
  const origin = first.point;
  const h = solve(equations(pairs, origin));
  if (!h) return null;
  for (const row of h) row[2] -= row[0] * origin.x + row[1] * origin.y;
  return pairs.every(({ point }) => dot(h[2], point) > 1e-6) ? h : null;
}
