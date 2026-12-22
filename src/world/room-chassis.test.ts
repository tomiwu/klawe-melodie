import { Box3, Vector3 } from "three";
import { expect, it } from "vitest";
import {
  buildChassis,
  CHASSIS_FALLBACK,
  chassisColor,
  chassisSpec,
} from "./room-chassis";

function deckCloud(count: number, rgb: number[]) {
  const positionsMm = new Float32Array(count * 3);
  const colors = new Uint8Array(count * 3);
  for (let i = 0; i < count; i++) {
    positionsMm.set([i, 10, -200], i * 3);
    colors.set(rgb, i * 3);
  }
  return { positionsMm, rgb: colors };
}

it("falls back to dark charcoal without points or with too few", () => {
  expect(CHASSIS_FALLBACK).toBe(0x2a2d34);
  expect(chassisColor()).toBe(CHASSIS_FALLBACK);
  expect(chassisColor(deckCloud(3, [200, 10, 10]))).toBe(CHASSIS_FALLBACK);
  const outside = {
    ...deckCloud(20, [1, 2, 3]),
    positionsMm: new Float32Array(60),
  };
  expect(chassisColor(outside)).toBe(CHASSIS_FALLBACK);
});

it("samples the median colour of the rear deck", () => {
  const cloud = deckCloud(20, [10, 20, 30]);
  expect(chassisColor(cloud)).toBe((10 << 16) + (20 << 8) + 30);
});

it("fills the 877 x 271 x 96 mm envelope", () => {
  const box = new Box3();
  for (const part of chassisSpec().boxes) {
    box.expandByPoint(new Vector3(part.min.x, part.min.y, part.min.z));
    box.expandByPoint(new Vector3(part.max.x, part.max.y, part.max.z));
  }
  expect(box.min.toArray()).toEqual([-438.5, -82, -271]);
  expect(box.max.toArray()).toEqual([438.5, 14, 5]);
});

it("keeps the keybed free above the body", () => {
  const body = chassisSpec().boxes.find((part) => part.name === "body");
  expect(body?.max.y).toBeLessThan(-10);
  const deck = chassisSpec().boxes.find((part) => part.name === "deck");
  expect(deck?.max.z).toBe(-136.8);
});

it("builds a group with one mesh per part", () => {
  const group = buildChassis();
  expect(group.children).toHaveLength(chassisSpec().boxes.length);
  const bounds = new Box3().setFromObject(group);
  expect(bounds.min.x).toBeCloseTo(-438.5);
  expect(bounds.max.y).toBeCloseTo(14);
});
