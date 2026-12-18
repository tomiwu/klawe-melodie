import { expect, test } from "vitest";
import { detectTags, type Tag } from "./aruco";
import type { Point } from "./types";

const width = 320,
  height = 180;
const codes = [0xb532, 0x0f9a] as const;

function frame() {
  return new Uint8Array(width * height).fill(224);
}

function draw(
  gray: Uint8Array,
  code: number,
  cx: number,
  size: number,
  angle = 0,
  tilt = 0,
  mirror = false,
) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle);
  const sign = mirror ? -1 : 1;
  const scale = Math.cos(tilt),
    perspective = Math.sin(tilt) * 0.45;
  const cy = height / 2;
  function corner(x: number, y: number) {
    const r = size / (1 + perspective * y);
    return {
      x: cx + sign * r * (cos * x - sin * scale * y),
      y: cy + r * (sin * x + cos * scale * y),
    };
  }
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const u = ((i + 0.5 - cx) * sign) / size,
        v = (j + 0.5 - cy) / size;
      const h = (v * cos - u * sin) / scale;
      const k = 6 / (1 - perspective * h);
      const x = Math.floor(3 + (u * cos + v * sin) * k),
        y = Math.floor(3 + h * k);
      if (x < 0 || y < 0 || x >= 6 || y >= 6) continue;
      const border = Math.min(x, y) === 0 || Math.max(x, y) === 5;
      const white = !border && code & (1 << (15 - (y - 1) * 4 - (x - 1)));
      gray[j * width + i] = white ? 224 : 24;
    }
  }
  return [
    corner(-0.5, -0.5),
    corner(0.5, -0.5),
    corner(0.5, 0.5),
    corner(-0.5, 0.5),
  ];
}

function check(tags: Tag[], id: number, expected: Point[], tolerance = 1) {
  const tag = tags.find((t) => t.id === id);
  expect(tag?.corners).toHaveLength(4);
  tag?.corners.forEach(({ x, y }, i) => {
    const point = expected[i] as Point;
    expect(Math.hypot(x * width - point.x, y * height - point.y)).toBeLessThan(
      tolerance,
    );
  });
}

for (const mirror of [false, true]) {
  for (const turn of [0, 1, 2, 3]) {
    test(`returns canonical corners for turn ${String(turn)} and mirror ${String(mirror)}`, () => {
      const gray = frame();
      const angle = (turn * Math.PI) / 2;
      const a = draw(gray, codes[0], 80, 84, angle, 0, mirror);
      const b = draw(gray, codes[1], 240, 30, angle, 0, mirror);
      const tags = detectTags(gray, width, height);
      expect(tags).toHaveLength(2);
      check(tags, 0, a, 0.01);
      check(tags, 1, b, 0.01);
    });
  }
  test(`reads both tags at 40 degrees with noise and mirror ${String(mirror)}`, () => {
    const gray = frame();
    const tilt = (40 * Math.PI) / 180;
    const a = draw(gray, codes[0], 80, 92, 0.74, tilt, mirror);
    const b = draw(gray, codes[1], 240, 68, -0.42, -tilt, mirror);
    let seed = 42;
    for (const [i, value] of gray.entries()) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      gray[i] = Math.max(
        0,
        value * (0.65 + (0.35 * (i % width)) / width) +
          (seed / 2 ** 32) * 36 -
          18,
      );
    }
    const tags = detectTags(gray, width, height);
    expect(tags).toHaveLength(2);
    check(tags, 0, a);
    check(tags, 1, b);
  });
}

test("corrects one covered cell but rejects two bit errors", () => {
  const gray = frame();
  const corners = draw(gray, codes[0], 80, 72);
  for (let y = 66; y < 78; y++) gray.fill(24, y * width + 56, y * width + 68);
  draw(gray, codes[1] ^ 3, 240, 72);
  const tags = detectTags(gray, width, height);
  expect(tags).toHaveLength(1);
  check(tags, 0, corners);
});

test("rejects a broken border and a tag behind a hand", () => {
  const gray = frame();
  draw(gray, codes[0], 80, 72);
  draw(gray, codes[1], 240, 72);
  for (let y = 54; y < 66; y++) gray.fill(224, y * width + 68, y * width + 80);
  for (let y = 40; y < 140; y++)
    gray.fill(170, y * width + 230, y * width + 300);
  expect(detectTags(gray, width, height)).toEqual([]);
});

test("finds a blurred tag near the frame edge", () => {
  const gray = frame();
  const corners = draw(gray, codes[1], 38, 72);
  const blurred = gray.map(
    (value, i) =>
      (value * 2 +
        (gray[i - 1] ?? value) +
        (gray[i + 1] ?? value) +
        (gray[i - width] ?? value) +
        (gray[i + width] ?? value)) /
      6,
  );
  check(detectTags(blurred, width, height), 1, corners, 0.5);
});

test("ignores empty frames, flat regions, stripes, and other codes", () => {
  expect(detectTags(new Uint8Array(), 0, 0)).toEqual([]);
  expect(detectTags(new Uint8Array(), width, height)).toEqual([]);
  const gray = frame();
  expect(detectTags(gray, width, height)).toEqual([]);
  draw(gray, 0, 80, 72);
  draw(gray, 0xaaaa, 240, 72);
  for (let y = 5; y < 9; y++) gray.fill(0, y * width, y * width + width);
  expect(detectTags(gray, width, height)).toEqual([]);
});
