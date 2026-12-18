import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { SkinnedMesh, Vector3, type Object3D } from "three";
import { lengthen, taper } from "./shape";

async function load() {
  const data = new Uint8Array(readFileSync("public/hands/right.glb"));
  return (await new GLTFLoader().parseAsync(data.buffer, "")).scene;
}
const at = (model: Object3D, name: string) =>
  model.getObjectByName(name)?.getWorldPosition(new Vector3()) ?? new Vector3();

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
  const mesh = model.getObjectByProperty("isSkinnedMesh", true) as
    SkinnedMesh | undefined;
  if (!(mesh instanceof SkinnedMesh)) throw new Error("No skin");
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
