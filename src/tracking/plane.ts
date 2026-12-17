import type { Detection } from "../camera/detect";
import type { Calibration } from "../camera/mapping";
import type { Joint, Point, TrackedHand } from "../camera/types";
import { BLACK_PITCHES, WHITE_PITCHES, keyX } from "../hand/layout";
import { isBlackKey } from "../notes/colours";
import type { Hand, Id } from "./session";

const clamp = (x: number, low: number, high: number) =>
  Math.min(high, Math.max(low, x));
const pitches = [...BLACK_PITCHES, ...WHITE_PITCHES];
const centre = (pitch: number) => keyX(pitch) ?? -100;

export function surface(pitch: number, p: Joint): Joint {
  const x = centre(pitch);
  if (isBlackKey(pitch))
    return {
      x: clamp(p.x, x - 0.29, x + 0.29),
      y: 0.25 - 0.14,
      z: clamp(p.z, -2.99, 0.59),
    };
  const front = {
    x: clamp(p.x, x - 0.46, x + 0.46),
    y: -0.14,
    z: clamp(p.z, 0.61, 2.99),
  };
  const stem = {
    x: clamp(
      p.x,
      x - (isBlackKey(pitch - 1) ? 0.19 : 0.46),
      x + (isBlackKey(pitch + 1) ? 0.19 : 0.46),
    ),
    y: -0.14,
    z: clamp(p.z, -2.99, 2.99),
  };
  return distance(p, front) < distance(p, stem) ? front : stem;
}

export function distance(p: Joint, q: Joint) {
  return Math.hypot(p.x - q.x, p.z - q.z);
}

function under(p: Joint) {
  return pitches.find((n) => distance(p, surface(n, p)) < 0.011) ?? null;
}

function edge(
  a: Point | undefined,
  b: Point | undefined,
  x: number,
  fallback: number,
) {
  if (!a || !b) return fallback;
  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x || 1);
}

function rectify(d: Detection, p: Point, mirrored: boolean) {
  const x = (mirrored ? 1 - p.x : p.x) * d.width;
  const y = p.y * d.height;
  const [a, b, c, e] = d.corners;
  const front = edge(a, b, x, d.top);
  const back = edge(e, c, x, d.bottom);
  const z = 3 - (6 * (y - front)) / Math.max(1, back - front);
  const dy = y - d.mid;
  const lines = d.keys.map((k) => ({ x: k.x + dy * k.lean, y: k.x }));
  const i = clamp(lines.findLastIndex((k) => k.x < x) + 1, 1, lines.length - 1);
  const u = edge(lines[i - 1], lines[i], x, x) / d.width;
  return { x: mirrored ? 1 - u : u, z };
}

export function plane(
  cal: Calibration | null,
  d: Detection | null,
  mirrored: boolean,
) {
  const project = (p: Point) =>
    d?.found
      ? rectify(d, p, mirrored)
      : { x: p.x, z: 1 + (0.84 - p.y) * 11.25 };
  const origin = cal ? project(cal.low.point).x : 0;
  const x0 = cal ? centre(cal.low.pitch) : 0;
  const step = cal
    ? (project(cal.high.point).x - origin) / (centre(cal.high.pitch) - x0)
    : 1 / 15;
  return (p: Point, y = 0) => {
    const q = project(p);
    return { x: x0 + (q.x - origin) / step, z: q.z, y };
  };
}

function sideOf(joints: Joint[], fallback: Hand["side"]) {
  const span = (joints[17]?.x ?? 0) - (joints[5]?.x ?? 0);
  return Math.abs(span) < 0.35 ? fallback : span > 0 ? "R" : "L";
}

export function measure(h: TrackedHand, map: ReturnType<typeof plane>): Hand {
  const image = h.image ?? [];
  const heights = image.map((p, i) => -(h.world?.[i]?.z ?? p.z) * 24);
  const base = Math.min(0, ...heights);
  const joints = image.map((p, i) => map(p, (heights[i] ?? 0) - base));
  const side = sideOf(joints, h.side);
  const tips = h.tips.map((p, i) => {
    const measured = map(p, joints[(i + 1) * 4]?.y);
    return {
      side,
      finger: (i + 1) as Id["finger"],
      measured,
      under: under(measured),
    };
  });
  return { side, state: "tracked", scale: 4, joints, tips };
}
