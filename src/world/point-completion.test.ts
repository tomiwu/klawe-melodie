import { Color, Vector3 } from "three";
import { expect, it } from "vitest";
import { completionLayer } from "../play3d/cloud";
import { keyAt, toStage } from "./keys";
import { completePoints, type PointSamples } from "./point-completion";

function cloud(positions: number[], rgb = [213, 148, 92]) {
  return {
    positionsMm: new Float32Array(positions),
    rgb: new Uint8Array(rgb),
    heightAt: () => undefined,
  };
}

function points(samples: PointSamples) {
  return Array.from({ length: samples.positionsMm.length / 3 }, (_, i) =>
    new Vector3().fromArray(samples.positionsMm, i * 3),
  );
}

const key = keyAt(60);
const hand = Array.from({ length: 21 }, (_, index) => {
  if (!index) return new Vector3(0, 32, 80);
  const finger = Math.floor((index - 1) / 4);
  return new Vector3((finger - 2) * 17, 32, 18 - 15 * ((index - 1) % 4));
});

it("fills an unsupported side of the finger and palm from nearby skin only", () => {
  const observed = cloud(
    [0, 38, -24, 0, 41, 46, 0, 0, -23],
    [213, 148, 92, 213, 148, 92, 255, 255, 255],
  );
  const { generated } = completePoints(observed, [hand], []);
  const samples = points(generated);
  expect(samples.some((p) => p.y < 28 && p.z < -20 && Math.abs(p.x) < 6)).toBe(
    true,
  );
  expect(samples.some((p) => p.y === 23 && p.z > 40)).toBe(true);
  expect(
    samples.every((p) => p.distanceTo(new Vector3(0, 38, -24)) >= 2.09),
  ).toBe(true);
  expect(samples.every((p) => Math.abs(p.x) < 20)).toBe(true);
  expect(generated.rgb.length).toBe(generated.positionsMm.length);
  expect(generated.rgb.every((v, i) => v === [213, 148, 92][i % 3])).toBe(true);
});

it("fills a key shadow without crossing the outline or mixing adjacent colors", () => {
  const x = key.x;
  const observed = cloud(
    [x, 0, -10, x, 0, -30, x + 14, 0, -20],
    [200, 205, 210, 210, 215, 220, 0, 0, 0],
  );
  const original = observed.positionsMm.slice();
  const rgb = observed.rgb.slice();
  const result = completePoints(observed, [], [key]);
  const samples = points(result.generated);
  expect(samples.some((p) => p.distanceTo(new Vector3(x, 0, -20)) < 3)).toBe(
    true,
  );
  expect(
    samples.every((p) => p.y === 0 && Math.abs(p.x - x) <= key.width / 2),
  ).toBe(true);
  expect(result.generated.rgb.every((v) => v >= 200)).toBe(true);
  expect(result.observed).toBe(observed);
  expect(result.generated.positionsMm.buffer).not.toBe(
    observed.positionsMm.buffer,
  );
  expect(result.generated.rgb.buffer).not.toBe(observed.rgb.buffer);
  expect(observed.positionsMm).toEqual(original);
  expect(observed.rgb).toEqual(rgb);
  expect("heightAt" in result.generated).toBe(false);
  expect(completePoints(observed, [], [key]).generated).toEqual(
    result.generated,
  );
});

it("follows the key angle and does not invent evidence for distant surfaces", () => {
  const down = keyAt(60, 1);
  const observed = cloud([key.x, -9, -10]);
  const samples = points(
    completePoints(observed, [], [down, keyAt(61)]).generated,
  );
  expect(samples.length).toBeGreaterThan(0);
  for (const p of samples)
    expect(p.y).toBeCloseTo(-(p.z + key.depth) * Math.tan(down.angle), 4);
  expect(completePoints(cloud([]), [hand], [key]).generated.rgb).toHaveLength(
    0,
  );
  expect(
    completePoints(observed, [[], hand], [keyAt(84)]).generated.rgb,
  ).toHaveLength(0);
});

it.each([true, false])(
  "keeps the generated layer separate and applies debug tint: %s",
  (debug) => {
    const layer = completionLayer(debug);
    const observed = cloud([0, 38, -24]);
    const hands = [
      {
        side: "L" as const,
        joints: hand.map((p) => new Vector3().copy(toStage(p))),
      },
    ];
    layer.update(observed, hands, []);
    const geometry = layer.points.geometry;
    expect(layer.points.visible).toBe(true);
    expect(geometry.getAttribute("position").count).toBeGreaterThan(0);
    const rgb = new Color().fromBufferAttribute(
      geometry.getAttribute("color"),
      0,
    );
    expect(rgb.getHex() === 0xd5945c).toBe(!debug);
    layer.update(observed, hands, []);
    expect(layer.points.geometry).toBe(geometry);
    layer.update(undefined, [], []);
    expect(layer.points.visible).toBe(false);
  },
);
