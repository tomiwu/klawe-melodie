import { BufferGeometry, Group, Points, PointsMaterial } from "three";
import { expect, it, vi } from "vitest";
import { boxMesh, disposeTree, panelMesh, shade } from "./room-mesh";

it("scales every colour channel and clamps at white", () => {
  expect(shade(0x204060, 0.5)).toBe(0x102030);
  expect(shade(0xf0f0f0, 2)).toBe(0xffffff);
});

it("places a box between its corners", () => {
  const mesh = boxMesh({
    name: "box",
    min: { x: -2, y: 0, z: 1 },
    max: { x: 2, y: 4, z: 7 },
    color: 0x101010,
  });
  mesh.geometry.computeBoundingBox();
  const size = mesh.geometry.boundingBox?.getSize(mesh.position.clone());
  expect(size?.toArray()).toEqual([4, 4, 6]);
  expect(mesh.position.toArray()).toEqual([0, 2, 4]);
  expect(mesh.name).toBe("box");
});

it("places a panel with its rotation", () => {
  const mesh = panelMesh({
    name: "wall",
    center: { x: 1, y: 2, z: 3 },
    width: 10,
    height: 6,
    rotation: { x: 0, y: Math.PI / 2, z: 0 },
    color: 0x404040,
  });
  expect(mesh.position.toArray()).toEqual([1, 2, 3]);
  expect(mesh.rotation.y).toBeCloseTo(Math.PI / 2);
});

it("disposes geometries and materials of meshes and points", () => {
  const box = boxMesh({
    name: "box",
    min: { x: 0, y: 0, z: 0 },
    max: { x: 1, y: 1, z: 1 },
    color: 0,
  });
  const points = new Points(new BufferGeometry(), new PointsMaterial());
  const group = new Group();
  group.add(box, points, new Group());
  const spies = [box.geometry, points.geometry, points.material].map((item) =>
    vi.spyOn(item, "dispose"),
  );
  const material = vi.spyOn(box.material, "dispose");
  disposeTree(group);
  for (const spy of [...spies, material]) expect(spy).toHaveBeenCalledOnce();
});
