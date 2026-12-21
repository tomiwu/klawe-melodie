import { readFileSync } from "node:fs";
import { decode } from "jpeg-js";
import { expect, test } from "vitest";
import { detectKeyboard, guidance, hasKeyboard, imagePoint } from "./detect";

test("fits sloping keys and octave gaps in the backlit keyboard band", () => {
  const d = detectKeyboard(
    decode(readFileSync("test/fixtures/camera/cam-1.jpg")),
  );
  expect(d.guidance).toBe("good");
  const middle = d.stickers.filter(({ x }) => x > 0.2 && x < 0.65);
  const octave = [0, 2, 4, 5, 7, 9, 11];
  expect(middle.map((s) => s.pitchClass)).toEqual([...octave, ...octave]);
  expect(d.stickers.every((s) => Math.abs(s.y - 0.805) < 0.02)).toBe(true);
  expect(Math.abs(d.top * 4 - 562)).toBeLessThan(10);
  expect(Math.abs(d.bottom * 4 - 675)).toBeLessThan(10);
  expect(d.count).toBeGreaterThanOrEqual(17);
  expect(d.groups.slice(0, 6)).toEqual([3, 2, 3, 2, 3, 2]);
  expect(d.keys.slice(0, 5).map((k) => k.note)).toEqual([
    "F#",
    "G#",
    "A#",
    "C#",
    "D#",
  ]);
  expect(d.keys[0]?.lean).toBeLessThan(-0.5);
  expect(d.keys.at(-1)?.lean).toBeGreaterThan(0.5);
  expect(guidance({ ...d, tilt: 0.2, count: 5 })).toBe("straight");
  expect(guidance({ ...d, bottom: 180, tilt: 0.2 })).toBe("raise");
  expect(hasKeyboard({ ...d, guidance: "straight" })).toBe(true);
});

test("finds black keys along the vertical image axis", () => {
  const width = 240,
    height = 320;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const step of [1, 2, 4, 5, 6, 8, 9, 11, 12, 13]) {
    for (let y = step * 20; y < step * 20 + 10; y++) {
      data.fill(0, (y * width + 80) * 4, (y * width + 140) * 4);
    }
  }
  const d = detectKeyboard({ width, height, data });
  expect(d.vertical).toBe(true);
  expect(d.keys).toHaveLength(10);
  expect(imagePoint(d, { x: 25, y: d.mid })).toEqual({
    x: 130 / width,
    y: 25 / height,
  });
});

test("rejects an empty image", () => {
  expect(
    detectKeyboard({
      width: 320,
      height: 240,
      data: new Uint8Array(320 * 240 * 4),
    }).guidance,
  ).toBe("missing");
});
