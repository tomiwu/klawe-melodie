import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { videoObservations } from "../camera/depth";
import { nominal } from "../world/camera";
import {
  depthOptions,
  depthPixels,
  depthRefresh,
  fixtureDepth,
} from "./depth-map";

it.each([
  ["", "auto"],
  ["auto", "auto"],
  ["invalid", "auto"],
  ["full", "full"],
])("selects the depth refresh mode for %s", (value, expected) => {
  expect(depthRefresh(new URLSearchParams({ depthRefresh: value }))).toBe(
    expected,
  );
});

it("outlines only the crop perimeter in auto mode", () => {
  const inverse = new Float32Array(100).fill(3);
  const map = { width: 10, height: 10, inverse };
  const roi = { x: 0.2, y: 0.3, width: 0.8, height: 0.5 };
  const plain = depthPixels(map);
  expect(depthPixels({ ...map, roi }, "full")).toEqual(plain);
  const outline = depthPixels({ ...map, roi });
  for (let i = 0; i < 100; i++) {
    const x = i % 10;
    const y = Math.floor(i / 10);
    const edge = x === 2 || x === 9 || y === 3 || y === 7;
    const changed = outline[i * 4] !== plain[i * 4];
    expect(changed).toBe(edge && x >= 2 && y >= 3 && y <= 7);
  }
});

it.each([
  ["depth=1&cloud=fixture", false, false],
  ["debug=0&depth=1", false, false],
  ["debug=1&cloud=local", true, false],
  ["debug=1&depth=1", true, true],
  ["debug=1&depth=1&cloud=fixture", true, true],
] as const)("gates the map for %s", (query, debug, visible) => {
  expect(depthOptions(new URLSearchParams(query))).toEqual({ debug, visible });
});

it("maps increasing inverse depth from violet to yellow and skips invalid samples", () => {
  const inverse = new Float32Array([-4, 0, 4, NaN, Infinity]);
  const rgba = depthPixels({ width: 5, height: 1, inverse });
  expect([...rgba.slice(0, 4)]).toEqual([68, 1, 84, 255]);
  expect([...rgba.slice(4, 8)]).toEqual([33, 145, 140, 255]);
  expect([...rgba.slice(8, 12)]).toEqual([253, 231, 37, 255]);
  expect(rgba.slice(12)).toEqual(new Uint8ClampedArray(8));
  expect(
    depthPixels({ width: 1, height: 1, inverse: new Float32Array([2]) }),
  ).toEqual(rgba.slice(4, 8));
});

it("loads the local inference fixture and rejects missing or truncated data", async () => {
  const bytes = new Uint8Array(readFileSync("src/play3d/depth-fixture.bin"));
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response(bytes))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(bytes.slice(1))),
  );
  try {
    const map = await fixtureDepth();
    expect(map.width * map.height).toBe(259 * 147);
    expect(map.inverse).toEqual(bytes);
    expect(new Set(map.inverse).size).toBeGreaterThan(200);
    await expect(fixtureDepth()).rejects.toThrow("unavailable");
    await expect(fixtureDepth()).rejects.toThrow("size");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("shows raw local output before registration and when the metric fit fails", async () => {
  const inverse = new Float32Array([1, 2, 3, 4]);
  const infer = vi.fn().mockResolvedValue(inverse);
  let now = 100;
  const store = videoObservations(infer, true, () => now);
  const raster = { width: 2, height: 2, rgba: new Uint8ClampedArray(16) };
  const frame = { atMs: 100, hands: [] };
  expect(store.depth(100)).toBeUndefined();
  await store.submit(raster, frame);
  expect(store.depth(99)).toBeUndefined();
  expect(store.depth(350)?.inverse).toBe(inverse);
  const camera = nominal();
  now = 500;
  await store.submit(raster, { ...frame, atMs: 500 }, camera);
  expect(store.read(camera, 600)).toBeUndefined();
  expect(store.depth(600)?.inverse).toBe(inverse);
  infer.mockResolvedValueOnce(new Float32Array(3));
  now = 800;
  await store.submit(raster, { ...frame, atMs: 800 }, camera);
  expect(store.depth(900)?.inverse).toBe(inverse);
  expect(store.depth(2701)).toBeUndefined();
  now = 4000;
  await store.submit(raster, { ...frame, atMs: now });
  expect(store.depth(3999)).toBeUndefined();
  expect(store.depth(4001)?.inverse).toBe(inverse);
  expect(store.depth(6201)).toBeUndefined();
  const normal = videoObservations(infer, false, () => 100);
  await normal.submit(raster, frame);
  expect(normal.depth(100)).toBeUndefined();
  normal.setPreview(true);
  await normal.submit(raster, frame);
  expect(normal.depth(100)?.inverse).toBe(inverse);
  normal.setPreview(false);
  normal.reset();
  await normal.submit(raster, frame, camera);
  expect(normal.depth(100)?.inverse).toBe(inverse);
});
