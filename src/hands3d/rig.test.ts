import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fixtureFrame } from "../camera/fixture";
import { midiFusion } from "../signal/midi-fusion";
import { detector } from "../tracking/detection";
import type { Output } from "../tracking/session";
import {
  MAX_ROOT_Z,
  arch,
  bind,
  blendPose,
  forearm,
  padSnapshot,
  thumbConfig,
} from "./rig";
import { Mesh, MeshPhysicalMaterial, type Object3D } from "three";

async function load(name: string) {
  const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer, "");
  return bind(scene);
}

function session() {
  const run = detector({ mirrored: false, offsetMs: 0 });
  let seq = 0;
  const camera = run({
    kind: "camera",
    seq: ++seq,
    receivedMs: 0,
    frame: fixtureFrame(0, 3000),
    estimatedTime: false,
  });
  const play = (pitch: number, velocity: number): Output =>
    run({
      kind: "midi",
      seq: ++seq,
      receivedMs: seq,
      event: { t: seq, data: [144, pitch, velocity] },
    });
  return { camera, play };
}

it("reports the fade and hides a nearly invisible hand", async () => {
  const rig = await load("right");
  const levels: number[] = [];
  rig.onFade((v) => levels.push(v));
  const { camera } = session();
  rig.apply(camera, { visibility: 0.4 });
  expect(rig.root.visible).toBe(true);
  expect(levels).toEqual([0.4]);
  expect(rig.apply(camera, { visibility: 0 })).toEqual([]);
  expect(rig.root.visible).toBe(false);
  rig.apply(camera);
  expect(levels.at(-1)).toBe(1);
  expect(rig.root.visible).toBe(true);
});

it("presses a pad toward the key as the fusion weight grows", async () => {
  const rig = await load("right");
  const { camera, play } = session();
  const down = play(77, 90);
  const fusion = midiFusion();
  rig.apply(camera, { fusion: fusion.update(camera, 0) });
  const free = rig.apply(camera, { fusion: fusion.update(camera, 16) });
  let pads = free;
  let at = 16;
  for (let i = 0; i < 20; i++)
    pads = rig.apply(down, { fusion: fusion.update(down, (at += 16)) });
  const legacy = rig.apply(down);
  expect(pads[0]?.y).toBeCloseTo(legacy[0]?.y ?? NaN, 1);
  expect(pads[0]?.y).toBeLessThan(free[0]?.y ?? NaN);
  const half = midiFusion();
  half.update(down, 0);
  const early = rig.apply(down, { fusion: half.update(down, 16) });
  expect(early[0]?.y).toBeGreaterThan(pads[0]?.y ?? NaN);
}, 30000);

it("recomputes with fusion even for the same output", async () => {
  const rig = await load("right");
  const { play } = session();
  const down = play(77, 90);
  const fusion = midiFusion();
  const first = rig.apply(down, { fusion: fusion.update(down, 0) });
  const second = rig.apply(down, { fusion: fusion.update(down, 400) });
  expect(second).not.toBe(first);
  expect(rig.apply(down)).toBe(rig.apply(down));
});

it("keeps the root inside the screen for an extreme depth spike", async () => {
  const rig = await load("right");
  const { camera } = session();
  const spiked: Output = {
    ...camera,
    hands: camera.hands.map((h) => ({
      ...h,
      tips: h.tips.map((tip) => ({
        ...tip,
        measured: { ...tip.measured, z: 4.55 },
      })),
    })),
  };
  rig.apply(spiked, { visibility: 1 });
  expect(rig.root.position.z).toBeLessThanOrEqual(MAX_ROOT_Z);
});

it("extends the hand with a shadowed warm skin forearm", async () => {
  const rig = await load("right");
  const arm = rig.root.children.find((child) => child === forearmOf(rig.root));
  expect(arm).toBeDefined();
  const mesh = forearm();
  expect(mesh.castShadow).toBe(true);
  expect(mesh.receiveShadow).toBe(true);
  expect(mesh.material).toBeInstanceOf(MeshPhysicalMaterial);
  expect(mesh.material.color.getHexString()).toBe("c28162");
  expect(mesh.children).toHaveLength(0);
});

it("arches free fingers more in the middle than at the thumb and pinky", () => {
  expect(arch(2)).toBeGreaterThan(arch(0));
  expect(arch(2)).toBeGreaterThan(arch(4));
  expect(arch(9)).toBe(0);
});

function forearmOf(root: Object3D) {
  return root.children.find(
    (child) => child instanceof Mesh && child.castShadow,
  );
}

it("snapshots the geometry as plain copied values", async () => {
  const rig = await load("right");
  const { camera } = session();
  const before = rig.geometrySnapshot();
  expect(before.side).toBe("R");
  expect(before.pads).toEqual([]);
  expect(before.joints.length).toBeGreaterThan(21);
  rig.apply(camera);
  const after = rig.geometrySnapshot();
  expect(after.scale).toBe(rig.root.scale.x);
  expect(after.pads.map((pad) => pad.finger)).toEqual([1, 2, 3, 4, 5]);
  const joint = after.joints[0];
  expect(joint?.name).toBe("wrist");
  expect(joint?.position).toHaveLength(3);
  expect(joint?.localRotation).toHaveLength(4);
  expect(joint?.restRotation).toHaveLength(4);
  const copy = after.joints.map((j) => [...j.position]);
  after.joints.forEach((j) => j.position.fill(99));
  expect(rig.geometrySnapshot().joints.map((j) => [...j.position])).toEqual(
    copy,
  );
});

it("snapshots the left hand and an unreachable pad", async () => {
  const rig = await load("left");
  expect(rig.geometrySnapshot().side).toBe("L");
  expect(
    padSnapshot({ side: "L", finger: 2, x: 1, y: 2, z: 3, unreachable: true }),
  ).toEqual({ finger: 2, position: [1, 2, 3], unreachable: true });
});

const NEUTRAL_RESIDUAL = {
  dx: 0,
  dy: 0,
  dz: 0,
  scaleMul: 1,
  pitch: 0,
  roll: 0,
  yaw: 0,
  thumbDx: 0,
  thumbDy: 0,
  thumbDz: 0,
  thumbTuck: 0,
  thumbCurl: 0,
  indexDx: 0,
  indexDz: 0,
  middleDz: 0,
  ringDz: 0,
  pinkyDx: 0,
};

it("blends the learned pose back to the baseline", () => {
  const residual = {
    ...NEUTRAL_RESIDUAL,
    dx: 1,
    dy: 1,
    dz: 1,
    scaleMul: 2,
    pitch: 1,
    roll: 1,
    yaw: 1,
    thumbTuck: 1,
  };
  const none = blendPose(residual, 0);
  expect(none.height).toBeCloseTo(1.5);
  expect(none.depth).toBeCloseTo(3.85);
  expect(none.residual).toEqual(NEUTRAL_RESIDUAL);
  const full = blendPose(residual, 1);
  expect(full.height).toBeCloseTo(1.9);
  expect(full.depth).toBeCloseTo(3.8);
  expect(full.residual).toEqual({ ...residual, scaleMul: 2.2 });
  expect(blendPose(residual, 0.5).residual.scaleMul).toBeCloseTo(1.6);
  expect(blendPose(residual, 0.5).residual.thumbTuck).toBeCloseTo(0.5);
});

it("builds the thumb config from the learned parameters", () => {
  const config = thumbConfig({
    ...NEUTRAL_RESIDUAL,
    thumbTuck: 0.3,
    thumbCurl: 0.1,
  });
  expect(config.coneRad).toBeCloseTo((22 * Math.PI) / 180);
  expect(config.mcpMin).toBeCloseTo((2 * Math.PI) / 180);
  expect(config.ipMin).toBeCloseTo((8 * Math.PI) / 180);
  expect(config.ipMax).toBeCloseTo((64 * Math.PI) / 180);
  expect(config.downBias).toBe(0.35);
  expect(config.tuck).toBe(0.3);
  expect(config.curlBias).toBe(0.1);
});

it("smooths the residual and resets it when the hand disappears", async () => {
  const rig = await load("right");
  const { camera } = session();
  const first = rig.apply(camera);
  const again = rig.apply({ ...camera });
  expect(again).toHaveLength(5);
  rig.apply(camera, { visibility: 0 });
  const restarted = rig.apply({ ...camera });
  expect(restarted.map((p) => p.finger)).toEqual(first.map((p) => p.finger));
  restarted.forEach((pad, i) => {
    const before = first[i] as (typeof first)[number];
    expect(pad.x).toBeCloseTo(before.x, 6);
    expect(pad.z).toBeCloseTo(before.z, 6);
  });
});
