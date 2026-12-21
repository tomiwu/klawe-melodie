import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SkinnedMesh, Vector3, type Object3D } from "three";
import { lengthen, taper } from "./shape";
import { bind } from "./rig";
import { vertex } from "./contact";

async function load(name = "right") {
  const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
  return (await new GLTFLoader().parseAsync(data.buffer, "")).scene;
}
const at = (model: Object3D, name: string) =>
  model.getObjectByName(name)?.getWorldPosition(new Vector3()) ?? new Vector3();

function skin(model: Object3D) {
  const mesh = model.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("No skin");
  return mesh as SkinnedMesh;
}

test("the fingers get longer and the palm keeps its size", async () => {
  const model = await load();
  model.updateMatrixWorld(true);
  const knuckle = "middle-finger-phalanx-proximal";
  const palm = at(model, "middle-finger-metacarpal").distanceTo(
    at(model, knuckle),
  );
  const finger = at(model, knuckle).distanceTo(at(model, "middle-finger-tip"));
  lengthen(model);
  expect(
    at(model, "middle-finger-metacarpal").distanceTo(at(model, knuckle)),
  ).toBeCloseTo(palm, 6);
  const longer = at(model, knuckle).distanceTo(at(model, "middle-finger-tip"));
  expect(longer / finger).toBeGreaterThan(1.05);
  expect(longer / finger).toBeLessThan(1.15);
});

test("the finger skin gets slimmer and the palm skin does not move", async () => {
  const model = await load();
  const mesh = skin(model);
  const position = mesh.geometry.getAttribute("position");
  const before = Float32Array.from(position.array);
  taper(mesh);
  const joints = mesh.geometry.getAttribute("skinIndex");
  const names = mesh.skeleton.bones.map((b) => b.name);
  let moved = 0;
  let still = 0;
  for (let i = 0; i < position.count; i++) {
    const shift = Math.hypot(
      position.getX(i) - (before[i * 3] as number),
      position.getY(i) - (before[i * 3 + 1] as number),
      position.getZ(i) - (before[i * 3 + 2] as number),
    );
    const bones = [0, 1, 2, 3].map((k) => names[joints.getComponent(i, k)]);
    if (bones.every((n) => n === "wrist" || n?.endsWith("metacarpal")))
      still = Math.max(still, shift);
    else if (shift > 1e-6) moved++;
  }
  expect(still).toBeLessThan(1e-6);
  expect(moved).toBeGreaterThan(position.count / 4);
});

function checkClosed(mesh: SkinnedMesh) {
  const index = mesh.geometry.getIndex();
  if (!index) throw new Error("Missing skin faces");
  const edges = new Set<string>();
  for (let i = 0; i < index.count; i++) {
    const a = index.getX(i);
    const b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
    edges.add(`${String(a)}:${String(b)}`);
  }
  expect(edges.size).toBe(index.count);
  const open = [...edges].filter(
    (edge) => !edges.has(edge.split(":").reverse().join(":")),
  );
  expect(open).toEqual([]);
}

test.each(["left", "right"])(
  "the %s wrist tapers to a smooth closed end",
  async (name) => {
    const model = await load(name);
    bind(model);
    const mesh = skin(model);
    checkClosed(mesh);
    const { geometry } = mesh;
    const count = geometry.getAttribute("position").count;
    for (const key of ["skinIndex", "skinWeight", "uv", "normal", "color"])
      expect(geometry.getAttribute(key).count).toBe(count);
    const points = Array.from({ length: count }, (_, i) => vertex(mesh, i));
    const width = (z: number) => {
      const x = points.filter((p) => p.z > z).map((p) => p.x);
      return Math.max(...x) - Math.min(...x);
    };
    expect(width(0.6)).toBeGreaterThan(width(1.5));
    expect(width(1.5)).toBeGreaterThan(width(2));
    expect(width(2.18)).toBeLessThan(width(0.6) * 0.5);
    expect(Math.max(...points.map((p) => p.z))).toBeLessThan(2.4);
    const wrist = mesh.skeleton.bones.findIndex(
      (bone) => bone.name === "wrist",
    );
    const cap = points.flatMap((p, i) => (p.z > 1.8 ? [i] : []));
    expect(cap.length).toBeGreaterThan(50);
    const facing = cap.map((i) => {
      expect(geometry.getAttribute("skinIndex").getX(i)).toBe(wrist);
      expect(geometry.getAttribute("skinWeight").getX(i)).toBe(1);
      return new Vector3()
        .fromBufferAttribute(geometry.getAttribute("normal"), i)
        .transformDirection(mesh.matrixWorld).z;
    });
    expect(Math.max(...facing)).toBeGreaterThan(0.97);
    expect(Math.min(...facing)).toBeGreaterThan(0);
    expect(Math.min(...facing)).toBeLessThan(0.65);
  },
);
