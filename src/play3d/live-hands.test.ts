import { readFileSync } from "node:fs";
import { Points, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it } from "vitest";
import { handSurface } from "../../test/support/hand-surface";
import { handKey, type Joint, type Side } from "../camera/types";
import { projectPose, solvePose } from "../hands3d/anatomy";
import { bind } from "../hands3d/rig";
import { handPipeline } from "../signal/pipeline";
import type { Hand } from "../tracking/session";
import { toStage, toWorld } from "../world/keys";
import { comparisonMode, handModes } from "./hand-mode";
import { liveHands } from "./live-hands";

function placed(side: Side, wrist: Joint, center: Joint) {
  const sample = handSurface(false, "curl", side);
  const hand = sample.output.hands[0] as Hand;
  const knuckles = [5, 9, 13, 17];
  const shift = new Vector3()
    .copy(toStage(center))
    .multiplyScalar(5)
    .sub(wrist);
  for (const i of knuckles) shift.sub(hand.joints[i] as Joint);
  shift.divideScalar(4);
  const joints = hand.joints.map((p) => new Vector3().copy(p).add(shift));
  joints[0] = new Vector3().copy(wrist);
  return {
    ...hand,
    joints,
    tips: hand.tips.map((tip) => ({
      ...tip,
      measured: joints[4 * tip.finger] as Joint,
    })),
  };
}

it.each(handModes)(
  "keeps both Test 1 wrists visible in %s before depth arrives",
  (mode) => {
    expect(comparisonMode(new URLSearchParams({ hands: mode }))).toBe(mode);
    const left = {
      x: -4.741865247577218,
      y: 0.5260281412937531,
      z: 11.391193577184008,
    };
    const right = { x: 15.18378009425694, y: 1.2405374138162477, z: 11.4 };
    const hands = [
      placed("L", left, {
        x: -171.5475125006216,
        y: 40.68563901808473,
        z: 83.40143616479799,
      }),
      placed("R", right, {
        x: 215.4367433031056,
        y: 49.71343244587718,
        z: 114.06851541535106,
      }),
    ];
    const pipeline = handPipeline(() => false, undefined, true);
    const output = { ...handSurface(false, "curl").output, hands };
    const layer = liveHands();
    const smooth = pipeline.update(output, 1160.4);
    smooth.visibility = { L: 1, R: 0.6598380094842196 };
    layer.update(smooth, 100, { mode });
    expect(layer.poses(smooth)).toMatchObject([
      { side: "L", position: left, state: "tracked", visible: true, weight: 1 },
      {
        side: "R",
        position: right,
        state: "tracked",
        visible: true,
        weight: smooth.visibility.R,
      },
    ]);
    for (const group of layer.group.children) {
      const points = group.children.find(
        (child): child is Points => child instanceof Points,
      );
      expect(points?.visible).toBe(true);
      expect(points?.geometry.getAttribute("position").count).toBe(21);
    }
    layer.update(smooth, 0, { mode });
    expect(layer.poses(smooth).some((p) => p.visible)).toBe(false);
    layer.reset();
    expect(layer.group.children).toHaveLength(0);
  },
);

it("keeps traced joints on the projected pose despite surface and key offsets", async () => {
  const data = new Uint8Array(readFileSync("public/hands/right.glb"));
  const rig = bind((await new GLTFLoader().parseAsync(data.buffer, "")).scene);
  const { output, points: measured } = handSurface(false, "open");
  const raw = output.hands[0] as Hand;
  raw.joints = measured.map(toStage);
  const hand = projectPose(raw, solvePose(raw));
  output.hands = [hand];
  const points = hand.joints.map((p) => new Vector3().copy(toWorld(p)));
  const smooth = handPipeline(() => false, undefined, true).update(output, 100);
  const layer = liveHands();
  const positionsMm = new Float32Array(22 * 3);
  const inset = new Vector3(0, 12, -9);
  points.forEach((p, i) =>
    p
      .clone()
      .add(inset)
      .toArray(positionsMm, i * 3),
  );
  positionsMm.set([1000, 1000, 1000], 63);
  const patch = {
    positionsMm,
    joints: points,
    key: handKey(hand),
    rgb: new Uint8Array(positionsMm.length),
    indices: Uint8Array.from([...points.keys(), 0]),
  };
  layer.update(smooth, 100, { mode: "procedural", patches: [patch] });
  for (let i = 0; i < 12; i++) {
    const moved = layer.update(smooth, 100, {
      mode: "procedural",
      patches: [],
    });
    expect(moved).toBe(smooth.output);
    rig.apply(moved, {
      trace: true,
      fusion: { contact: () => ({ point: inset, weight: 1 }) },
    });
  }
  expect(rig.root.visible).toBe(true);
  rig.landmarks().forEach((p, i) => {
    const target = new Vector3().fromArray(positionsMm, i * 3);
    expect(target.distanceTo(toWorld(p))).toBeCloseTo(15);
    expect(p.distanceTo(hand.joints[i] as Joint)).toBeLessThan(0.0001);
  });
  expect(layer.update(smooth, 100, { mode: "cloud" })?.hands[0]).toBe(
    smooth.output?.hands[0],
  );
});
