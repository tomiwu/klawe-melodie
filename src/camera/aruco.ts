import { contours, type Image, type Quad } from "./aruco-contours";
import { refine } from "./aruco-edges";
import { fit, project, type Homography } from "./homography";
import type { Point } from "./types";

export type Tag = { id: 0 | 1; corners: Point[] };

function sample(image: Image, map: Homography, x: number, y: number) {
  let sum = 0;
  for (const dx of [-0.18, 0, 0.18]) {
    for (const dy of [-0.18, 0, 0.18]) {
      const p = project(map, { x: x + dx, y: y + dy });
      sum += Number(
        image.gray[Math.floor(p.z) * image.width + Math.floor(p.x)],
      );
    }
  }
  return sum / 9;
}

function payload(image: Image, corners: Quad) {
  const map = fit(
    corners.map(({ x, y }, i) => ({
      point: { x: i === 1 || i === 2 ? 6 : 0, y: i >= 2 ? 6 : 0 },
      x,
      z: y,
    })),
  );
  if (!map) return null;
  const values = Array.from({ length: 36 }, (_, i) =>
    sample(image, map, (i % 6) + 0.5, Math.floor(i / 6) + 0.5),
  );
  const low = Math.min(...values),
    high = Math.max(...values);
  if (high - low < 45) return null;
  const bits = values.map((value) => Number(value > (low + high) / 2));
  if (bits.some((bit, i) => bit && isBorder(i))) return null;
  return bits.filter((_, i) => !isBorder(i));
}

function isBorder(i: number) {
  return i < 6 || i >= 30 || i % 6 === 0 || i % 6 === 5;
}

function match(word: number, code: number) {
  const error = word ^ code;
  return (error & (error - 1)) === 0;
}

function identify(bits: number[], start: number, step: number) {
  const indices = [0, 3, 15, 12];
  const origin = Number(indices[start]);
  const dx = (Number(indices[(start + step + 4) % 4]) - origin) / 3;
  const dy = (Number(indices[(start - step + 4) % 4]) - origin) / 3;
  let word = 0;
  for (let i = 0; i < 16; i++)
    word =
      (word << 1) |
      Number(bits[origin + (i % 4) * dx + Math.floor(i / 4) * dy]);
  if (match(word, 0xb532)) return 0;
  if (match(word, 0x0f9a)) return 1;
  return null;
}

function decode(bits: number[], corners: Quad): Tag | null {
  for (const step of [1, -1]) {
    for (let start = 0; start < 4; start++) {
      const id = identify(bits, start, step);
      if (id !== null)
        return {
          id,
          corners: corners.map(
            (_, i) => corners[(start + step * i + 4) % 4] as Point,
          ),
        };
    }
  }
  return null;
}

function detectTag(image: Image, quad: Quad) {
  const corners = refine(image, quad);
  const bits = payload(image, corners);
  return bits ? decode(bits, corners) : null;
}

export function detectTags(
  gray: Uint8Array,
  width: number,
  height: number,
): Tag[] {
  if (Math.min(width, height) < 12 || gray.length !== width * height) return [];
  const image = { gray, width, height };
  const tags: Tag[] = [];
  for (const quad of contours(image)) {
    const tag = detectTag(image, quad);
    if (tag)
      tags.push({
        id: tag.id,
        corners: tag.corners.map(({ x, y }) => ({
          x: Math.max(0, Math.min(1, x / width)),
          y: Math.max(0, Math.min(1, y / height)),
        })),
      });
  }
  return tags;
}
