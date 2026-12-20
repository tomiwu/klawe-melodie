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
  padSnapshot,
  thumbConfig,
} from "./rig";
import { Mesh, MeshPhysicalMaterial, SkinnedMesh, Vector3 } from "three";
import { vertex } from "./contact";
import { pitchMm } from "../world/keys";
import { handScan } from "./scan";
import { cloudFixture } from "../play3d/cloud-fixture";
import { teacherCommand } from "../play3d/hand";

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

it("rejects low confidence, partial and folded scans and locks the initial median", () => {
  const scan = handScan();
  const h = fixtureFrame(0, 3000).hands[0];
  if (!h?.world) throw Error();
  const world = h.world.map((p) => ({ ...p, z: 0 }));
  scan.add("L", { ...h, score: 0.2 }, 0);
  scan.add("L", { ...h, world: undefined }, 0);
  scan.add("L", { ...h, world: world.map((p) => ({ ...p, x: 0 })) }, 0);
  scan.add(
    "L",
    { ...h, world: world.map((p, i) => (i === 9 ? { ...p, y: 0 } : p)) },
    0,
  );
  scan.add(
    "L",
    { ...h, world: world.map((p, i) => (i === 8 ? { ...p, y: 0.08 } : p)) },
    0,
  );
  for (let i = 0; i < 10; i++) scan.add("R", { ...h, world }, i * 160);
  scan.add("R", h, 2200);
  scan.add("L", h, 2300);
  scan.lock();
  expect(scan.profile("L")).toBeUndefined();
  expect(scan.profile("R")?.lengthMm).toBeCloseTo(83);
  expect(scan.profile("R")?.widthMm).toBeCloseTo(Math.hypot(57, 27));
  expect(scan.profile("R")?.fingersMm[2]).toBeCloseTo(69);
});

it.each(["left", "right"])(
  "keeps all seven %s scan lengths across motion and contact",
  async (name) => {
    const rig = await load(name);
    const { camera, play } = session();
    const profile = {
      widthMm: 54.2,
      lengthMm: 83,
      fingersMm: [77.8, 79.1, 83.8, 77, 62.4],
    } as const;
    for (const frame of [camera, play(81, 90)]) {
      rig.apply({
        ...frame,
        hands: frame.hands.map((h) => ({ ...h, profile })),
      });
      const { joints } = rig.geometrySnapshot();
      const at = (n: number) =>
        new Vector3().fromArray(joints[n]?.position ?? []);
      const landmarks = rig.landmarks();
      expect(landmarks).toHaveLength(21);
      expect(landmarks[0]).toEqual(at(0));
      expect(landmarks[5]).toEqual(at(6));
      expect(landmarks[20]).toEqual(at(24));
      const mm = (a: number, b: number) => at(a).distanceTo(at(b)) * pitchMm;
      expect(mm(6, 21)).toBeCloseTo(profile.widthMm);
      expect(mm(0, 11)).toBeCloseTo(profile.lengthMm);
      profile.fingersMm.forEach((length, i) => {
        const j = i * 5 + 1;
        expect(mm(j, j + 1) + mm(j + 1, j + 2) + mm(j + 2, j + 3)).toBeCloseTo(
          length,
        );
      });
    }
    rig.apply(camera);
    expect(rig.geometrySnapshot().pads).toHaveLength(5);
  },
);

it("drives the same skin from the teacher and the camera and projects the posed mesh", async () => {
  const rig = await load("right");
  const { output, fusion } = teacherCommand(
    {
      visible: true,
      hand: "R",
      finger: 3,
      x: 2.5,
      mirrored: false,
      down: [0, 0, 1, 0, 0],
    },
    67,
  );
  const pads = rig.apply(output, { fusion });
  expect(pads[2]?.x).toBeCloseTo(4.5, 2);
  expect(pads[2]?.y).toBeCloseTo(0, 2);
  expect(rig.apply(session().camera)[2]?.x).toBeGreaterThan(10);
  const cloud = cloudFixture([rig.root]);
  expect(cloud?.positionsMm.length).toBeGreaterThan(24000);
  expect(cloud?.rgb.includes(238)).toBe(true);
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

it.each(["left", "right"])(
  "extends the %s wrist with one continuous skin",
  async (name) => {
    const rig = await load(name);
    const mesh = rig.root.getObjectByProperty("isSkinnedMesh", true) as
      SkinnedMesh | undefined;
    if (!(mesh instanceof SkinnedMesh)) throw new Error("Missing skin");
    expect(rig.root.children.some((child) => child instanceof Mesh)).toBe(
      false,
    );
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
    expect(mesh.material).toBeInstanceOf(MeshPhysicalMaterial);
    const points = Array.from(
      { length: mesh.geometry.getAttribute("position").count },
      (_, i) => vertex(mesh, i),
    );
    expect(points.filter((p) => p.z > 2).length).toBeGreaterThan(16);
    expect(points.every((p) => p.z < 3.1)).toBe(true);
  },
);

it("arches free fingers more in the middle than at the thumb and pinky", () => {
  expect(arch(2)).toBeGreaterThan(arch(0));
  expect(arch(2)).toBeGreaterThan(arch(4));
  expect(arch(9)).toBe(0);
});

it.each(["left", "right"])(
  "rests the %s fingertips above the observed keys with a curved middle finger",
  async (name) => {
    const rig = await load(name);
    const { camera } = session();
    const hand = camera.hands.find((h) => h.side === rig.side);
    if (!hand) throw new Error("Missing hand");
    const pads = rig.apply(camera);
    for (const [i, pad] of pads.entries()) {
      const tip = hand.tips[i]?.measured;
      if (!tip) throw new Error("Missing tip");
      expect(Math.abs(pad.x - tip.x)).toBeLessThan(0.1);
      expect(Math.abs(pad.z - tip.z)).toBeLessThan(0.15);
      expect(pad.y).toBeGreaterThan(0);
      expect(pad.y).toBeLessThan(0.35);
    }
    const { joints } = rig.geometrySnapshot();
    const pip = joints[12]?.position;
    const dip = joints[13]?.position;
    const tip = joints[14]?.position;
    if (!pip || !dip || !tip) throw new Error("Missing middle finger");
    expect(pip[1]).toBeGreaterThan(dip[1]);
    expect(dip[1]).toBeGreaterThan(tip[1]);
    expect(pip[2]).toBeGreaterThan(tip[2]);
  },
);

it("tracks a tucked thumb base without translating the wrist", async () => {
  const rig = await load("right");
  const { camera } = session();
  rig.apply(camera);
  const before = rig.geometrySnapshot().joints;
  const hand = camera.hands.find((h) => h.side === "R");
  if (!hand) throw new Error("Missing hand");
  const joints = hand.joints.map((p, i) =>
    i === 1 ? { ...p, z: p.z + 2.5 } : p,
  );
  rig.apply({ ...camera, hands: [{ ...hand, joints }] });
  const after = rig.geometrySnapshot().joints;
  const travel =
    (after[1]?.position[2] ?? NaN) - (before[1]?.position[2] ?? NaN);
  expect(travel).toBeGreaterThan(0.2);
  expect(travel).toBeLessThan(0.9);
  expect(after[0]?.position).toEqual(before[0]?.position);
});

it("lets a free thumb fold back while the middle finger holds a key", async () => {
  const rig = await load("right");
  const down = session().play(81, 90);
  const hand = down.hands.find((h) => h.side === "R");
  const contact = down.held[0]?.contact;
  if (!hand || !contact) throw new Error("Missing contact");
  const thumb = [
    { x: 11.55, y: 0.4, z: 6.3 },
    { x: 10.85, y: 0.5, z: 5.6 },
    { x: 10.75, y: 0.5, z: 4.8 },
    { x: 10.8, y: 0.5, z: 3.9 },
  ];
  const joints = hand.joints.map((joint, i) => thumb[i - 1] ?? joint);
  const tips = hand.tips.map((tip) => ({
    ...tip,
    measured: joints[4 * tip.finger] ?? tip.measured,
  }));
  const pads = rig.apply({ ...down, hands: [{ ...hand, joints, tips }] });
  const base = rig.geometrySnapshot().joints[1]?.position;
  expect(base?.[2]).toBeGreaterThan(5.7);
  expect(pads[2]?.x).toBeCloseTo(contact.x, 2);
  expect(pads[2]?.y).toBeCloseTo(contact.y, 2);
  expect(pads[2]?.z).toBeCloseTo(contact.z, 2);
});

it("keeps both pads on the keys when the wrist turns for a wide chord", async () => {
  const rig = await load("right");
  const { play } = session();
  play(77, 90);
  const chord = play(84, 90);
  const held = chord.held.map((key) => {
    if (key.pitch !== 84 || !key.contact) return key;
    const { x, y, z } = key.contact;
    return { ...key, pitch: 86, contact: { x: x + 1, y, z: z + 1 } };
  });
  const pads = rig.apply({ ...chord, held });
  expect(held).toHaveLength(2);
  for (const { chosen, contact } of held) {
    const pad = chosen && pads[chosen.finger - 1];
    if (!pad || !contact) throw new Error("Missing contact");
    const error = Math.hypot(
      pad.x - contact.x,
      pad.y - contact.y,
      pad.z - contact.z,
    );
    expect(error).toBeLessThan(0.04);
  }
});

it("reports a reach limit instead of stretching the bones for a wider chord", async () => {
  const rig = await load("right");
  const { play } = session();
  rig.apply(play(77, 90));
  const scale = rig.root.scale.clone();
  const chord = play(84, 90);
  const held = chord.held.map((key) => {
    if (key.pitch !== 84 || !key.contact) return key;
    const { x, y, z } = key.contact;
    return { ...key, pitch: 87, contact: { x: x + 1.55, y, z: z + 1 } };
  });
  const pads = rig.apply({ ...chord, held });
  expect(pads.some((p) => p.unreachable)).toBe(true);
  expect(rig.root.scale).toEqual(scale);
});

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
