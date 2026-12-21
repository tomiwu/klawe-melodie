import { expect, test } from "vitest";
import { detectKeyboard, hasKeyboard } from "./detect";
import { detectStickers } from "./stickers";

function scene() {
  const width = 320,
    height = 180;
  const data = new Uint8ClampedArray(4 * width * height).fill(255);
  function paint(x: number, y: number, w: number, h: number, rgb: number[]) {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) data.set(rgb, 4 * (j * width + i));
  }
  return { width, height, data, paint };
}

test("finds mirrored sticker centres without black-key tracks", () => {
  const image = scene();
  const colours = [
    [240, 30, 30],
    [255, 135, 0],
    [240, 220, 35],
    [20, 140, 80],
    [40, 165, 225],
    [25, 30, 120],
    [130, 40, 130],
  ];
  colours.forEach((rgb, i) => {
    const x = 214 - 20 * i;
    image.paint(x, 86, 16, 8, rgb);
    image.paint(x + 6, 88, 3, 4, [255, 255, 255]);
  });
  const d = detectKeyboard(image);
  expect(d.found).toBe(false);
  expect(hasKeyboard(d)).toBe(true);
  expect(d.stickers.map((s) => s.pitchClass)).toEqual([0, 2, 4, 5, 7, 9, 11]);
  d.stickers.forEach((s, i) => {
    expect(s.x).toBeCloseTo((98 + 20 * i) / 320, 6);
    expect(s.y).toBe(0.5);
  });
});

test("accepts a vertical sticker row in a side view", () => {
  const image = scene();
  image.paint(150, 20, 8, 16, [240, 30, 30]);
  image.paint(150, 40, 8, 16, [255, 135, 0]);
  image.paint(150, 60, 8, 16, [240, 220, 35]);
  image.paint(150, 80, 8, 16, [20, 140, 80]);
  const d = detectKeyboard(image);
  expect(d.stickers.map((s) => s.pitchClass)).toEqual([0, 2, 4, 5]);
  expect(hasKeyboard(d)).toBe(true);
  expect(hasKeyboard({ ...d, stickers: [] })).toBe(false);
});

test("ignores a red case, isolated colour, thin stripes and noise", () => {
  const image = scene();
  const red = [220, 20, 20];
  image.paint(0, 120, 320, 55, red);
  image.paint(10, 40, 15, 10, red);
  image.paint(31, 40, 15, 10, red);
  image.paint(52, 43, 15, 2, [230, 120, 0]);
  image.paint(200, 25, 15, 10, [20, 150, 75]);
  image.paint(240, 30, 1, 1, red);
  expect(detectStickers(image)).toEqual([]);
});
