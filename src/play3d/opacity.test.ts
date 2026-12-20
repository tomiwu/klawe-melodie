import { EqualDepth, Material, Mesh, SkinnedMesh, Skeleton } from "three";
import { expect, it } from "vitest";
import { NO_BADGES } from "./badges";
import { createHand } from "./hand";
import { handOpacity } from "./opacity";

it("writes skin depth at the same pose before it blends the nearest surface", () => {
  const layers = handOpacity();
  const skin = new SkinnedMesh();
  skin.bind(new Skeleton());
  const original = skin.material;
  skin.castShadow = true;
  layers.set(25);
  layers.add(skin);
  skin.position.set(1, 2, 3);
  skin.rotation.y = 0.4;
  skin.updateMatrixWorld(true);
  const depth = skin.children[0];
  if (!(depth instanceof SkinnedMesh)) throw new Error("No depth pass");
  expect(depth.skeleton).toBe(skin.skeleton);
  expect(depth.geometry).toBe(skin.geometry);
  expect(depth.matrixWorld).toEqual(skin.matrixWorld);
  expect(depth.castShadow).toBe(false);
  expect(depth.renderOrder).toBeLessThan(skin.renderOrder);
  expect(depth.material).toMatchObject({
    colorWrite: false,
    depthWrite: true,
    transparent: true,
  });
  expect(skin.material).toMatchObject({
    colorWrite: true,
    depthTest: true,
    depthFunc: EqualDepth,
    depthWrite: false,
    transparent: true,
    opacity: 0.25,
  });
  layers.set(100);
  expect(depth.visible).toBe(false);
  expect(skin.material).toBe(original);
  expect(skin.renderOrder).toBe(0);
});

it("keeps the teacher tint and draws the numbers after the hand", () => {
  const hand = createHand(NO_BADGES);
  const layers = handOpacity();
  layers.set(75);
  layers.add(hand.group);
  const palm = hand.group.children[0];
  if (!(palm instanceof Mesh) || !(palm.material instanceof Material))
    throw new Error("No palm");
  expect(palm.material.opacity).toBeCloseTo(0.46 * 0.75);
  expect(hand.badges[0]?.renderOrder).toBeGreaterThan(palm.renderOrder);
  layers.set(100);
  expect(palm.material).toMatchObject({ opacity: 0.46 });
  layers.set(25);
  expect(palm.material).toMatchObject({ opacity: 0.46 * 0.25 });
  expect(palm.children).toHaveLength(1);
});

it("fades one hand without changing the shared opacity", () => {
  const layers = handOpacity();
  const skin = new SkinnedMesh();
  skin.bind(new Skeleton());
  const original = skin.material;
  layers.set(100);
  const fade = layers.add(skin);
  expect(skin.material).toBe(original);
  fade(0.5);
  expect(skin.material).not.toBe(original);
  expect(skin.material).toMatchObject({ opacity: 0.5, transparent: true });
  fade(0.5);
  layers.set(50);
  expect(skin.material).toMatchObject({ opacity: 0.25 });
  fade(2);
  layers.set(100);
  expect(skin.material).toBe(original);
  fade(-1);
  expect(skin.material).toMatchObject({ opacity: 0 });
});

it("starts solid", () => {
  const skin = new SkinnedMesh();
  skin.bind(new Skeleton());
  const original = skin.material;
  handOpacity().add(skin);
  expect(skin.material).toBe(original);
  expect(skin.children).toHaveLength(1);
  expect(skin.children[0]?.visible).toBe(false);
});
