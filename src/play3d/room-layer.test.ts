import { Mesh } from "three";
import { expect, it, vi } from "vitest";
import { pitchMm } from "../world/keys";
import { buildFastRoom, roomLayer } from "./room-layer";

const border = {
  positionsMm: new Float32Array([900, 0, -60]),
  rgb: new Uint8Array([1, 2, 3]),
};

it("builds the desk and the chassis together", () => {
  const { group, border: none } = buildFastRoom();
  expect(group.children.map((child) => child.name)).toEqual([
    "desk",
    "chassis",
  ]);
  expect(none).toBeUndefined();
});

it("stays hidden until a room is set and scales millimetres to stage units", () => {
  const layer = roomLayer();
  expect(layer.group.visible).toBe(false);
  expect(layer.active()).toBe(false);
  layer.update(buildFastRoom(undefined, border));
  expect(layer.active()).toBe(true);
  expect(layer.group.children[0]?.scale.x).toBeCloseTo(1 / pitchMm);
  expect(layer.group.children[1]?.visible).toBe(true);
});

it("disposes the previous room when rebuilt or cleared", () => {
  const layer = roomLayer();
  const first = buildFastRoom();
  layer.update(first);
  const mesh = first.group.getObjectByProperty("isMesh", true);
  expect(mesh).toBeInstanceOf(Mesh);
  const spy = vi.spyOn((mesh as Mesh).geometry, "dispose");
  layer.update(buildFastRoom());
  expect(spy).toHaveBeenCalledOnce();
  layer.update(undefined);
  expect(layer.active()).toBe(false);
  expect(layer.group.children[0]?.children).toHaveLength(0);
});
