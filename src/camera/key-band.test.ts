import { expect, it } from "vitest";
import { detectKeyboard } from "./detect";
import { keyBand } from "./key-band";

const steps = [1, 2, 4, 5, 6, 8, 9, 11, 12, 13];
const scan = {
  keys: steps.map((step) => ({ x: step * 20 + 10, lean: 0 })),
  mid: 100,
  size: 40,
  unit: 20,
  center: 160,
  step: 0.25,
};

function scene(top: number, bottom: number, tilt = 0, covered: number[] = []) {
  return (x: number, y: number) => {
    const column = Math.floor(x / 20);
    const edge = tilt * (x - 160);
    if (y > bottom + edge) return 20;
    if (covered.includes(column) && y < top + 12) return 150;
    const dark = steps.includes(column) && Math.abs((x % 20) - 10) < 4;
    return dark && y > top + edge ? 20 : 240;
  };
}

it("finds the band between two rows", () => {
  const band = keyBand(scene(84.3, 118.6), scan);
  expect(Math.abs(Number(band.bandTop) - 84.3)).toBeLessThan(0.15);
  expect(Math.abs(Number(band.bandBottom) - 118.6)).toBeLessThan(0.15);
});

it("measures a tilted band and rejects keys under a hand", () => {
  const band = keyBand(scene(84.3, 118.6, 0.02, [4, 5, 6]), scan);
  expect(Math.abs(Number(band.bandTop) - 84.3)).toBeLessThan(0.15);
  expect(Math.abs(Number(band.bandBottom) - 118.6)).toBeLessThan(0.15);
  for (const tilt of band.bandTilts ?? []) expect(tilt).toBeCloseTo(0.02, 2);
});

it("gives no band without edges or with too few keys", () => {
  expect(keyBand(() => 128, scan)).toEqual({});
  expect(keyBand(scene(20, 118.6), scan)).toEqual({});
  const few = { ...scan, keys: scan.keys.slice(0, 4) };
  expect(keyBand(scene(84.3, 118.6), few)).toEqual({});
});

it("reads the band at the full image resolution", () => {
  const width = 1280,
    height = 720;
  const level = scene(105.75, 140.25);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const x = (width - (i % width) - 0.5) / 4;
    const y = (Math.floor(i / width) + 0.5) / 4;
    data.fill(level(x, y), 4 * i, 4 * i + 4);
  }
  const d = detectKeyboard({ width, height, data });
  expect(d.found).toBe(true);
  expect(Math.abs(Number(d.bandTop) - 105.75)).toBeLessThan(0.2);
  expect(Math.abs(Number(d.bandBottom) - 140.25)).toBeLessThan(0.2);
});

it("omits the band when no keyboard is found", () => {
  const data = new Uint8Array(320 * 240 * 4);
  expect(detectKeyboard({ width: 320, height: 240, data })).not.toHaveProperty(
    "bandTop",
  );
});
