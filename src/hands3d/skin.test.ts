import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  DataTexture,
  Mesh,
  MeshPhysicalMaterial,
  SkinnedMesh,
  Vector3,
  type Object3D,
} from "three";
import { fixtureFrame } from "../camera/fixture";
import { detector } from "../tracking/detection";
import { bind } from "./rig";
import { vertex } from "./contact";
import { setVideoSkinTint } from "./skin";

async function load(name: string) {
  const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
  return (await new GLTFLoader().parseAsync(data.buffer, "")).scene;
}

test.each(["left", "right"])(
  "each %s nail has a fitted plate and a pale free edge",
  async (name) => {
    const scene = await load(name);
    bind(scene);
    const plates = scene
      .getObjectsByProperty("name", "nail")
      .filter((node): node is Mesh => node instanceof Mesh);
    const geometry = plates.map((plate) => {
      const points = plate.geometry.getAttribute("position");
      const heights = Array.from({ length: points.count }, (_, i) =>
        points.getY(i),
      );
      const colors = plate.geometry.getAttribute("color");
      const indices = heights.map((_, i) => i);
      const tip = indices.find((i) => points.getZ(i) > 0.97);
      const bed = indices.find(
        (i) => Math.hypot(points.getX(i), points.getZ(i)) < 0.1,
      );
      if (tip === undefined || bed === undefined)
        throw new Error("Missing nail edge");
      expect(colors.getY(tip)).toBeGreaterThan(colors.getY(bed));
      expect(Math.max(...heights)).toBeLessThan(1.3);
      expect(Math.min(...heights)).toBeGreaterThan(0.1);
      expect(Math.min(...heights)).toBeLessThan(0.9);
      return plate.geometry;
    });
    expect(new Set(geometry).size).toBe(5);
  },
);

function skin(root: Object3D) {
  const mesh = root.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("Missing skin");
  return mesh as SkinnedMesh;
}

function nail(root: Object3D) {
  const plate = root.getObjectByName("nail");
  if (!(plate instanceof Mesh)) throw new Error("Missing nail");
  return plate as Mesh;
}

test("video tint keeps the original shading and changes only one hand", async () => {
  const { root } = bind(await load("left"));
  const other = bind(await load("right")).root;
  const colors = skin(root).geometry.getAttribute("color");
  const original = colors.clone();
  const nails = nail(root).geometry.getAttribute("color");
  const base = nails.getX(0);
  const opposite = nail(other).geometry.getAttribute("color");
  setVideoSkinTint(root, 0x794b37);
  const ratio = colors.getX(0) / original.getX(0);
  expect(ratio).toBeLessThan(0.6);
  expect(colors.getX(100) / original.getX(100)).toBeCloseTo(ratio, 6);
  expect(nails.getX(0) / base).toBeGreaterThan(ratio);
  expect(nails.getX(0)).toBeLessThan(base);
  expect(opposite.getX(0)).toBe(base);
  setVideoSkinTint(root, 0x794b37);
  expect(colors.getX(0) / original.getX(0)).toBe(ratio);
  setVideoSkinTint(root, 0xeac7b1);
  expect(colors.getX(0)).toBeGreaterThan(original.getX(0));
  setVideoSkinTint(root, undefined);
  expect(colors.array).toEqual(original.array);
  expect(nails.getX(0)).toBe(base);
});

test.each(["left", "right"])(
  "the %s hand has warm folds at each knuckle",
  async (name) => {
    const { root } = bind(await load(name));
    const mesh = skin(root);
    const material = mesh.material;
    if (
      !(material instanceof MeshPhysicalMaterial) ||
      !(material.map instanceof DataTexture)
    )
      throw new Error("Missing skin map");
    const { data, width, height } = material.map.image;
    if (!data) throw new Error("Missing pigment data");
    const joints = mesh.skeleton.bones.filter((bone) =>
      bone.name.endsWith("proximal"),
    );
    expect(joints).toHaveLength(5);
    for (const joint of joints) {
      const p = joint.getWorldPosition(new Vector3());
      const x = Math.round((0.5 + p.x / 11) * width);
      const y = Math.round(((p.z + 7) / 11) * height);
      const start = 4 * (y * width + x);
      expect(Number(data[start]) - Number(data[start + 1])).toBeGreaterThan(15);
    }
  },
);

test("the realistic skin keeps every rendered tip on its held contact", async () => {
  for (const name of ["left", "right"]) {
    const scene = await load(name);
    const rig = bind(scene);
    const mesh = skin(scene);
    expect(mesh.geometry.getAttribute("color").count).toBe(
      mesh.geometry.getAttribute("position").count,
    );
    const nails = [] as string[];
    scene.traverse((o) => {
      if (o.name === "nail") nails.push(o.parent?.name ?? "");
    });
    expect(nails).toHaveLength(5);
    expect(nails.every((n) => n.endsWith("phalanx-distal"))).toBe(true);
    const count = mesh.geometry.getAttribute("position").count;
    const run = detector({ mirrored: false, offsetMs: 0 });
    rig.apply(
      run({
        kind: "camera",
        seq: 1,
        receivedMs: 0,
        frame: fixtureFrame(0, 3000),
        estimatedTime: false,
      }),
    );
    const pitches =
      name === "left" ? [69, 67, 65, 64, 62] : [77, 79, 81, 83, 84];
    for (const [i, pitch] of pitches.entries()) {
      const output = run({
        kind: "midi",
        seq: 2 + i,
        receivedMs: 2 + i,
        event: { t: 2 + i, data: [144, pitch, 90] },
      });
      const pad = rig.apply(output)[i];
      const contact = output.held.at(-1)?.contact;
      if (!pad || !contact) throw new Error("No contact");
      const rendered = new Vector3(pad.x, pad.y, pad.z);
      const surface = Array.from({ length: count }, (_, k) => vertex(mesh, k));
      expect(
        Math.min(...surface.map((p) => p.distanceTo(rendered))),
      ).toBeLessThan(1e-6);
      expect(
        rendered.distanceTo(new Vector3(contact.x, contact.y, contact.z)),
      ).toBeLessThan(0.02);
      run({
        kind: "midi",
        seq: 20 + i,
        receivedMs: 20 + i,
        event: { t: 20 + i, data: [144, pitch, 0] },
      });
    }
  }
});
