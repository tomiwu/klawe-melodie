import type { Image, Quad } from "./aruco-contours";
import type { Point } from "./types";

type Line = { x: number; y: number; offset: number };

function gradient(image: Image, x: number, y: number, stride: number) {
  const { width, height, gray } = image;
  if (x < 1 || y < 1 || x >= width || y >= height) return 0;
  const i = y * width + x;
  return Number(gray[i - stride]) - Number(gray[i]);
}

function edge(image: Image, a: Point, b: Point): Line {
  if (Math.abs(b.x - a.x) > Math.abs(b.y - a.y)) {
    return fitLine(a, b, (u, v) => gradient(image, u, v, image.width));
  }
  const line = fitLine({ x: b.y, y: b.x }, { x: a.y, y: a.x }, (u, v) =>
    gradient(image, v, u, 1),
  );
  return { x: line.y, y: line.x, offset: line.offset };
}

function fitLine(
  a: Point,
  b: Point,
  read: (u: number, v: number) => number,
): Line {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const direction = Math.sign(dx);
  const length = Math.abs(dx);
  let weight = 0,
    x = 0,
    y = 0,
    xx = 0,
    xy = 0;
  for (let i = 0; i < length * 0.8; i++) {
    const t = 0.1 + i / length;
    const u = Math.floor(a.x + dx * t);
    const v = Math.round(a.y + dy * t);
    for (let j = v - 3; j <= v + 3; j++) {
      const w = Math.max(0, direction * read(u, j) - 8);
      weight += w;
      x += w * (u + 0.5);
      y += w * j;
      xx += w * (u + 0.5) ** 2;
      xy += w * (u + 0.5) * j;
    }
  }
  const slope = (weight * xy - x * y) / (weight * xx - x * x);
  const offset = (y - slope * x) / weight;
  return { x: -slope, y: 1, offset };
}

function intersection(a: Line, b: Line, corner: Point) {
  const det = a.x * b.y - a.y * b.x;
  const x = (a.offset * b.y - a.y * b.offset) / det;
  const y = (a.x * b.offset - a.offset * b.x) / det;
  return Math.hypot(x - corner.x, y - corner.y) <= 4 ? { x, y } : corner;
}

export function refine(image: Image, [a, b, c, d]: Quad): Quad {
  const ab = edge(image, a, b),
    bc = edge(image, b, c),
    cd = edge(image, c, d),
    da = edge(image, d, a);
  return [
    intersection(da, ab, a),
    intersection(ab, bc, b),
    intersection(bc, cd, c),
    intersection(cd, da, d),
  ];
}
