import { readFileSync } from "node:fs";
import { test, expect } from "vitest";
import { SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { bind } from "./rig";
import { detector } from "../tracking/detection";
import { fixtureFrame } from "../camera/fixture";
import type { Hand, Output, Id } from "../tracking/session";

function snapshot(side: Id["side"]): Output {
  const tips = ([1, 2, 3, 4, 5] as const).map((finger) => ({
    side,
    finger,
    measured: { x: side === "L" ? 5.5 - finger : finger - 0.5, y: 0, z: 1 },
    under: null,
  }));
  const hand: Hand = { side, tips, scale: 4, joints: [], state: "tracked" };
  const held = tips.map(({ finger, measured }, index) => ({
    pitch: [60, 62, 64, 65, 67][side === "L" ? 4 - index : index] as number,
    onSeq: finger,
    ranked: [],
    reason: "matched",
    margin: null,
    frameMs: 0,
    chosen: { side, finger },
    contact: { ...measured, y: -0.14 },
  }));
  return {
    t: 0,
    held,
    changes: held,
    hands: [hand],
    drift: false,
    calibration: null,
  };
}

test("a released fingertip moves with the next observation and disappears on loss", async () => {
  const data = new Uint8Array(readFileSync("public/hands/right.glb"));
  const { scene } = await new GLTFLoader().parseAsync(data.buffer, "");
  const rig = bind(scene);
  const update = detector({ mirrored: false, offsetMs: 0 });
  const observe = (seq: number, elapsed: number) =>
    update({
      kind: "camera",
      frame: fixtureFrame(seq, elapsed),
      estimatedTime: false,
      seq,
      receivedMs: seq,
    });
  const strike = (seq: number, velocity: number) =>
    update({
      kind: "midi",
      event: { t: seq, data: [144, 81, velocity] },
      seq,
      receivedMs: seq,
    });
  rig.apply(observe(1, 3000));
  const down = rig.apply(strike(2, 90))[2];
  expect(down?.y).toBeCloseTo(-0.28, 2);
  expect(rig.apply(strike(3, 0))[2]?.y).toBeGreaterThan(0);
  const moved = rig.apply(observe(4, 0))[2];
  expect(moved?.x).toBeCloseTo(8, 1);
  expect(rig.apply(observe(600, 5000))).toEqual([]);
  expect(rig.root.visible).toBe(false);
  expect(rig.root.position.length()).toBe(0);
});

for (const name of ["right", "left"])
  test(`${name} skin touches all five keys on the first frame`, async () => {
    const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
    const { scene } = await new GLTFLoader().parseAsync(data.buffer, "");
    const rig = bind(scene);
    const mesh = scene.getObjectByProperty("isSkinnedMesh", true) as
      SkinnedMesh | undefined;
    if (!(mesh instanceof SkinnedMesh)) throw Error();
    const output = snapshot(name === "left" ? "L" : "R");
    const copy = structuredClone(output);
    const pads = rig.apply(output);
    expect(output).toEqual(copy);
    expect(pads).toHaveLength(5);
    const vertices = Array.from(
      { length: mesh.geometry.getAttribute("position").count },
      (_, i) =>
        mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld),
    );
    for (const [i, pad] of pads.entries()) {
      const target = output.held[i]?.contact;
      expect(vertices.some((v) => v.distanceTo(pad) < 1e-6)).toBe(true);
      expect(pad.y).toBeCloseTo(-0.14, 2);
      expect(pad.x).toBeCloseTo(target?.x ?? 0, 1);
      expect(pad.z).toBeCloseTo(1, 1);
      expect(pad.unreachable).toBe(false);
    }
    expect(Math.abs((pads[0]?.x ?? 0) - (pads[4]?.x ?? 0))).toBeCloseTo(4, 1);
    const rel = rig.apply({ ...output, held: [] });
    expect(rel.every((p) => p.y > 0)).toBe(true);
    const black = structuredClone(output);
    const middle = black.held[2];
    if (middle) middle.contact = { x: 2, y: 0.11, z: 0.3 };
    expect(rig.apply(black)[2]?.y).toBeCloseTo(0.11, 2);
    const far = structuredClone(output);
    const first = far.held[0];
    if (first) first.contact = { x: 25, y: -0.14, z: 1 };
    expect(rig.apply(far)[0]?.unreachable).toBe(true);
    expect(rig.apply(undefined)).toEqual([]);
  });
