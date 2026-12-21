import { expect, it } from "vitest";
import { handMask } from "../camera/hand-mask";
import { nominal } from "./camera";
import { environmentCloud } from "./environment-cloud";
import type { PixelCloud } from "./point-cloud";

const camera = nominal();
const center = { x: 0.5, y: 0.5 };

function pixels(...heights: (number | undefined)[]): PixelCloud {
  const points: number[] = [];
  const colors: number[] = [];
  const offsets = heights.map((y, i) => {
    if (y === undefined) return -1;
    const offset = points.length;
    points.push(i * 40, y, -55);
    colors.push(100 + y, 120 - y, 140);
    return offset;
  });
  return {
    width: heights.length,
    height: 1,
    positionsMm: new Float32Array(points),
    rgb: new Uint8Array(colors),
    offsets: new Int32Array(offsets),
    heightAt: (uv) => heights[Math.floor(uv.x * heights.length)],
  };
}

function room() {
  const environment = environmentCloud();
  for (let i = 0; i < 3; i++) environment.update(camera, pixels(0, -50));
  return environment;
}

it("densifies stable surfaces without crossing depth or color edges and evicts recolored pixels", () => {
  const environment = environmentCloud(true);
  const frame = pixels(0, 2, 2, 2);
  frame.positionsMm[3] = 8;
  frame.rgb[9] = 230;
  for (let i = 0; i < 3; i++) environment.update(camera, frame);
  const background = environment.background();
  expect(background?.positionsMm).toHaveLength(5 * 3);
  expect(background?.positionsMm.slice(3, 6)).toEqual(
    new Float32Array([4, 1, -55]),
  );
  const occluded = environment.update(camera, pixels(51, 53, 60, 65));
  expect([...occluded.positionsMm]).toEqual([
    0, 51, -55, 40, 53, -55, 80, 60, -55, 120, 65, -55,
  ]);
  expect(environment.background()).toBeUndefined();
});

it("reuses the learned room and drops live points outside a new crop", () => {
  const environment = environmentCloud();
  for (let i = 0; i < 2; i++) environment.update(camera, pixels(0, -50));
  expect(environment.learned()).toBe(false);
  environment.update(camera, pixels(0, -50));
  expect(environment.learned()).toBe(true);
  const saved = environment.background();
  const patch = (left: number) => ({
    ...pixels(60, 75),
    rect: { left, top: 0, width: 1, height: 1 },
  });
  const left = environment.update(camera, patch(0));
  expect([...left.positionsMm]).toEqual([0, 60, -55, 0, 0, -55, 40, -50, -55]);
  const right = environment.update(camera, patch(1));
  expect([...right.positionsMm]).toEqual([
    40, 75, -55, 0, 0, -55, 40, -50, -55,
  ]);
  expect(environment.background()).toBe(saved);
  environment.reset();
  expect(environment.learned()).toBe(false);
});

it("averages position and color but measures height from the live frame", () => {
  const environment = environmentCloud();
  environment.update(camera, pixels(6));
  environment.update(camera, pixels(0));
  expect(environment.background()).toBeUndefined();
  const first = environment.update(camera, pixels(3));
  expect([...first.positionsMm]).toEqual([0, 3, -55]);
  expect([...first.rgb]).toEqual([103, 117, 140]);
  const next = environment.update(camera, pixels(-1));
  expect(next.positionsMm[1]).toBe(2);
  expect(next.rgb[0]).toBe(102);
  expect(next.heightAt(center)).toBe(-1);
  for (let i = 0; i < 50; i++) environment.update(camera, pixels(0));
  const saved = environment.update(camera, pixels(undefined));
  expect(saved.positionsMm[1]).toBeCloseTo(0, 0);
  expect([...saved.rgb]).toEqual([100, 120, 140]);
  expect(saved.heightAt(center)).toBeUndefined();
  expect(first.positionsMm[1]).toBe(3);
});

it("keeps a key and desk under a moving hand without trails or duplicate background samples", () => {
  const environment = room();
  const left = environment.update(
    camera,
    pixels(8, -50),
    new Uint8Array([1, 0]),
  );
  expect([...left.positionsMm]).toEqual([0, 8, -55, 0, 0, -55, 40, -50, -55]);
  const right = environment.update(
    camera,
    pixels(undefined, 70),
    new Uint8Array([0, 1]),
  );
  expect([...right.positionsMm]).toEqual([
    40, 70, -55, 0, 0, -55, 40, -50, -55,
  ]);
  const clear = environment.update(camera, pixels(0, -50));
  expect([...clear.positionsMm]).toEqual([0, 0, -55, 40, -50, -55]);
  expect([...clear.rgb]).toEqual([100, 120, 140, 50, 170, 140]);
});

it("rejects a depth jump and evicts a color change even without landmarks", () => {
  const environment = room();
  const object = pixels(80, -50);
  object.rgb.set([100, 120, 140, 220, 50, 10]);
  for (let i = 0; i < 2; i++) {
    const live = environment.update(camera, object);
    expect(live.positionsMm).toHaveLength(9);
    expect(live.rgb[3]).toBe(220);
  }
  const saved = environment.update(camera, pixels(undefined, undefined));
  expect([...saved.positionsMm]).toEqual([0, 0, -55]);
  expect([...saved.rgb]).toEqual([100, 120, 140]);
});

it("evicts a stored pixel at once when its live color moves by more than 24", () => {
  const environment = room();
  const shifted = pixels(0, -50);
  shifted.rgb.set([100 + 25, 120, 140, 50, 170, 140]);
  const live = environment.update(camera, shifted);
  expect([...live.rgb.slice(0, 3)]).toEqual([125, 120, 140]);
  const kept = pixels(0, -50);
  kept.rgb.set([100 + 24, 120, 140, 50, 170, 140]);
  const same = environmentCloud();
  for (let i = 0; i < 3; i++) same.update(camera, pixels(0, -50));
  expect(same.update(camera, kept).positionsMm).toHaveLength(6);
});

it("keeps hand border pixels out of the static background", () => {
  const environment = environmentCloud();
  const wide = (offset: number) => ({
    ...pixels(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
    rgb: new Uint8Array(36).fill(100),
    positionsMm: Float32Array.from({ length: 36 }, (_, i) =>
      i % 3 === 1 ? offset : i % 3 === 0 ? 40 * Math.floor(i / 3) : -55,
    ),
  });
  const mask = new Uint8Array(12);
  mask[2] = 1;
  for (let i = 0; i < 6; i++) environment.update(camera, wide(30), mask);
  const baked = environment.background()?.positionsMm ?? [];
  const xs = Array.from({ length: baked.length / 3 }, (_, i) => baked[3 * i]);
  expect(xs).not.toContain(80);
  expect(xs).not.toContain(40 * 4);
  expect(xs).toContain(40 * 10);
});

it("does not learn a sudden foreground object while the key is still a candidate", () => {
  const environment = environmentCloud();
  environment.update(camera, pixels(0));
  for (let i = 0; i < 8; i++) {
    const live = environment.update(camera, pixels(90));
    expect(live.positionsMm[1]).toBe(90);
  }
  expect(environment.background()).toBeUndefined();
  expect(environment.update(camera, pixels(0)).positionsMm).toHaveLength(3);
});

it("discards unconfirmed samples after a mask, a change or a missing frame", () => {
  const environment = environmentCloud();
  const mask = new Uint8Array([1]);
  for (let i = 0; i < 8; i++) {
    const live = environment.update(camera, pixels(50), mask);
    expect(live.positionsMm[1]).toBe(50);
  }
  expect(environment.update(camera, pixels(undefined)).rgb).toHaveLength(0);
  environment.update(camera, pixels(70));
  environment.update(camera, pixels(0));
  environment.update(camera, pixels(0));
  expect(environment.background()).toBeUndefined();
  environment.miss();
  environment.update(camera, pixels(0));
  expect(environment.background()).toBeUndefined();
});

it.each([
  { ...camera, center: { ...camera.center, x: 16 } },
  { ...camera, angles: { ...camera.angles, z: 0.036 } },
  { ...camera, mirrored: false },
])("resets when the camera moves from its original lock: %o", (next) => {
  const environment = room();
  const missing = pixels(undefined, undefined);
  const small = {
    ...camera,
    center: { ...camera.center, x: 10 },
    angles: { ...camera.angles, z: 0.018 },
  };
  expect(environment.update(small, missing).rgb).toHaveLength(6);
  expect(environment.update(next, missing).rgb).toHaveLength(0);
  expect(environment.background()).toBeUndefined();
});

it("drops saved points and candidates on reset or raster resize", () => {
  const environment = room();
  environment.reset();
  expect(environment.background()).toBeUndefined();
  expect(
    environment.update(camera, pixels(undefined, undefined)).rgb,
  ).toHaveLength(0);
  expect(room().update(camera, pixels(undefined)).rgb).toHaveLength(0);
});

it("masks the fingers, wrist and arm toward the frame edge", () => {
  const image = Array.from({ length: 21 }, (_, i) => ({
    x: i === 4 ? 0.35 : 0.5,
    y: i === 0 ? 0.6 : 0.4,
    z: 0,
  }));
  const mask = handMask({ width: 100, height: 80 }, [
    { side: "R", tips: [], score: 1, image },
    { side: "L", tips: [{ x: 0, y: 0 }], score: 1 },
  ]);
  expect(mask[0]).toBe(1);
  expect(mask[32 * 100 + 35]).toBe(1);
  expect(mask[48 * 100 + 50]).toBe(1);
  expect(mask[79 * 100 + 50]).toBe(1);
  expect(mask[79 * 100 + 10]).toBe(0);
  expect(mask[10 * 100 + 50]).toBe(0);
});
