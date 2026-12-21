import { readFileSync } from "node:fs";
import { Euler, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it, vi } from "vitest";
import type { Joint, Side } from "../camera/types";
import { teacherCommand } from "../play3d/hand";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand, Output } from "../tracking/session";
import { pitchMm } from "../world/keys";
import {
  projectPose,
  solvePose,
  tracePose,
  type AnatomicalPose,
} from "./anatomy";
import { bind } from "./rig";
import type { Proportions } from "./scan";

const child: Proportions = {
  widthMm: 51,
  lengthMm: 72,
  fingersMm: [62, 54, 63, 56, 44],
};
const rad = Math.PI / 180;

function hand(side: Side, profile?: Proportions): Hand {
  const tips = ([1, 2, 3, 4, 5] as const).map((finger) => ({
    side,
    finger,
    measured: { x: 0, y: 0, z: 0 },
    under: null,
  }));
  return { side, profile, joints: [], tips, scale: 4, state: "tracked" };
}

function command(t = 0): AnatomicalPose {
  const wave = Math.sin(t);
  return {
    wrist: new Vector3(4 + wave, 2.3, 7.8),
    orientation: new Quaternion().setFromEuler(
      new Euler(0.3, -0.2, 0.1 + wave),
    ),
    angles: Float64Array.of(
      0.1,
      0.7 + 0.5 * wave,
      -0.13,
      0.4,
      1.1,
      -0.08,
      0.2,
      0.78,
      0.05,
      0.15,
      0.6,
      0.17,
      0.36 + 0.25 * wave,
      0.27,
      0.4,
      0.23,
      0.17 + 0.1 * wave,
      0.12 - 0.1 * wave,
    ),
  };
}

function at(joints: Joint[], i: number) {
  return new Vector3().copy(joints[i] as Joint);
}

function expectProfile(joints: Joint[], profile: Proportions) {
  const mm = (i: number, j: number) =>
    at(joints, i).distanceTo(at(joints, j)) * pitchMm;
  expect(mm(0, 9)).toBeCloseTo(profile.lengthMm, 6);
  expect(mm(5, 17)).toBeCloseTo(profile.widthMm, 6);
  profile.fingersMm.forEach((length, finger) => {
    const start = 4 * finger + 1;
    [0.46, 0.31, 0.23].forEach((fraction, i) => {
      expect(mm(start + i, start + i + 1)).toBeCloseTo(length * fraction, 6);
    });
  });
}

it.each(["L", "R"] as const)(
  "recovers the %s rigid frame and all 18 independent channels",
  (side) => {
    const pose = command();
    const raw = hand(side, child);
    const fixed = projectPose(raw, pose);
    const solved = solvePose(fixed);
    expect(solved.wrist.distanceTo(pose.wrist)).toBeLessThan(1e-10);
    expect(solved.orientation.angleTo(pose.orientation)).toBeLessThan(1e-6);
    expect(solved.angles).toHaveLength(18);
    pose.angles.forEach((angle, i) => {
      expect(solved.angles[i]).toBeCloseTo(angle, 8);
    });
    expectProfile(fixed.joints, child);
    expect(tracePose(fixed).wrist).toBe(fixed.joints[0]);
    expect(raw.joints).toEqual([]);
    fixed.tips.forEach((tip) => {
      expect(tip.measured).toBe(fixed.joints[4 * tip.finger]);
    });
  },
);

function angle(points: Joint[], i: number) {
  const a = at(points, i + 1).sub(at(points, i));
  const b = at(points, i + 2).sub(at(points, i + 1));
  return a.angleTo(b) / rad;
}

it("allows full extension and clamps every bend without mutating prediction", () => {
  const raw = hand("R");
  const pose = command();
  pose.angles.fill(0);
  const open = projectPose(raw, pose);
  expectProfile(open.joints, defaultProportions);
  pose.angles.fill(100);
  const closed = projectPose(raw, pose);
  expect(pose.angles[0]).toBe(100);
  expectProfile(closed.joints, defaultProportions);
  expect(angle(closed.joints, 1)).toBeCloseTo(65);
  expect(angle(closed.joints, 2)).toBeCloseTo(80);
  expect(solvePose(closed).angles[0]).toBeCloseTo(90 * rad);
  expect(solvePose(closed).angles[2]).toBeCloseTo(9 * rad);
  for (const i of [5, 9, 13, 17]) {
    expect(angle(open.joints, i)).toBeCloseTo(0);
    expect(angle(open.joints, i + 1)).toBeCloseTo(0);
    expect(angle(closed.joints, i)).toBeCloseTo(110);
    expect(angle(closed.joints, i + 1)).toBeCloseTo(66);
  }
  pose.angles.fill(-100);
  const extended = solvePose(projectPose(raw, pose));
  expect(extended.angles[0]).toBeCloseTo(-20 * rad);
  expect(extended.angles[2]).toBeCloseTo(-20 * rad);
  expect(extended.angles[5]).toBeCloseTo(-13 * rad);
  expect(extended.angles[14]).toBeCloseTo(0);
  expect(extended.angles[15]).toBeCloseTo(0);
});

it("keeps prior spread for a vertical finger with no lateral evidence", () => {
  const pose = command();
  pose.angles[0] = Math.PI / 2;
  pose.angles[1] = 0;
  const vertical = projectPose(hand("R"), pose);
  expect(solvePose(vertical, pose).angles[2]).toBeCloseTo(-0.13);
  vertical.joints[7] = at(vertical.joints, 6);
  expect(solvePose(vertical, pose).angles[2]).toBeCloseTo(-0.13);
});

it("narrows spread as the MCP curls and permits thumb-under opposition", () => {
  const pose = command();
  pose.angles[0] = 70 * rad;
  pose.angles[2] = 1;
  pose.angles[12] = 2;
  const fixed = projectPose(hand("R"), pose);
  const solved = solvePose(fixed);
  expect(solved.angles[2]).toBeLessThan(10 * rad);
  expect(solved.angles[12]).toBeCloseTo(90 * rad);
  const local = at(fixed.joints, 4)
    .sub(pose.wrist)
    .applyQuaternion(pose.orientation.clone().invert());
  expect(local.x).toBeGreaterThan(0);
});

it("uses the prior for missing joints and rejects degenerate or nonfinite links", () => {
  const raw = hand("R");
  const before = command();
  expect(solvePose(raw, before)).toEqual(before);
  expect(solvePose(raw).angles).toEqual(new Float64Array(18));
  const flat = projectPose(raw, before);
  flat.joints[5] = at(flat.joints, 9);
  flat.joints[2] = at(flat.joints, 1);
  flat.joints[7] = new Vector3(NaN, 1, 0);
  flat.joints[15] = at(flat.joints, 14);
  const solved = solvePose(flat, before);
  expect(solved.orientation).toEqual(before.orientation);
  expect(solved.angles.every(Number.isFinite)).toBe(true);
  expect(before).toEqual(command());
});

it("holds CMC and IP for an impossible tip and resumes on consistent observations", () => {
  const previous = command();
  const next = command(1);
  next.angles[15] = 0.55;
  const current = projectPose(hand("L"), next);
  const tip = current.joints[4] as Joint;
  current.joints[4] = new Vector3(90, -50, 200);
  const covered = solvePose(current, previous);
  for (const i of [12, 13, 15])
    expect(covered.angles[i]).toBe(previous.angles[i]);
  current.joints[4] = tip;
  const visible = solvePose(current, covered);
  for (const i of [12, 13, 14, 15])
    expect(visible.angles[i]).toBeCloseTo(Number(next.angles[i]));
});

it("uses the distal observation for a bounded least-squares correction", () => {
  const fixed = projectPose(hand("R"), command());
  const start = at(fixed.joints, 7);
  const ray = at(fixed.joints, 8).sub(start);
  fixed.joints[8] = ray.applyAxisAngle(new Vector3(1, 0, 0), -0.16).add(start);
  const corrected = solvePose(fixed);
  expect(corrected.angles[1]).toBeGreaterThan(0.7);
  expect(corrected.angles[1]).toBeLessThan(0.86);
});

async function load(name: string) {
  const data = new Uint8Array(readFileSync(`public/hands/${name}.glb`));
  return bind((await new GLTFLoader().parseAsync(data.buffer, "")).scene);
}

function output(hands: Hand[]): Output {
  return {
    t: 0,
    hands,
    held: [],
    changes: [],
    drift: false,
    calibration: null,
  };
}

it("constrains raw traces and never queries MIDI or moves projected live joints", async () => {
  const rig = await load("right");
  const fixed = projectPose(hand("R", child), command());
  const contact = vi.fn(() => ({ point: new Vector3(50, 60, 80), weight: 1 }));
  const state = { trace: true, fusion: { contact } };
  const raw = structuredClone(fixed);
  raw.joints[8] = new Vector3(77, 33, 99);
  rig.apply(output([raw]), state);
  expectProfile(rig.landmarks(), child);
  rig.apply(output([fixed]), state);
  rig.landmarks().forEach((p, i) => {
    expect(p.distanceTo(at(fixed.joints, i))).toBeLessThan(1e-6);
  });
  expect(contact).not.toHaveBeenCalled();
  rig.apply(output([{ ...raw, profile: undefined }]), state);
  expectProfile(rig.landmarks(), defaultProportions);
});

it("drives teacher key contact with the same rigid skeleton", async () => {
  const rig = await load("left");
  const guide = {
    hand: "L" as const,
    visible: true,
    mirrored: true,
    x: 4.5,
    finger: 5,
    down: [0, 0, 0, 0, 1],
  };
  const free = teacherCommand({ ...guide, down: [] }, 60);
  rig.apply(free.output);
  expectProfile(rig.landmarks(), defaultProportions);
  const press = teacherCommand(guide, 60);
  const pads = rig.apply(press.output, { fusion: press.fusion });
  expect(pads[4]?.y).toBeCloseTo(0, 4);
  expectProfile(rig.landmarks(), defaultProportions);
});

it("solves, projects and updates both GLBs in under 2 ms per frame", async () => {
  const rigs = await Promise.all([load("left"), load("right")]);
  const frames = Array.from({ length: 120 }, (_, i) => [
    projectPose(hand("L", child), command(i / 12)),
    projectPose(hand("R"), command(i / 9)),
  ]);
  const previous: AnatomicalPose[] = [];
  function render(i: number) {
    const frame = frames[i % frames.length] as Hand[];
    const scene = output(
      frame.map((raw, index) => {
        const pose = solvePose(raw, previous[index]);
        previous[index] = pose;
        return projectPose(raw, pose);
      }),
    );
    for (const rig of rigs) rig.apply(scene, { trace: true });
  }
  for (let i = 0; i < frames.length; i++) render(i);
  const samples = new Float64Array(600);
  for (let i = 0; i < samples.length; i++) {
    const start = performance.now();
    render(i);
    samples[i] = performance.now() - start;
  }
  samples.sort();
  const mean = samples.reduce((a, b) => a + b) / samples.length;
  const p95 = Number(samples[Math.floor(0.95 * samples.length)]);
  console.info("Two-hand solve + project + GLB update (ms)", { mean, p95 });
  expect(mean).toBeLessThan(2);
  expect(p95).toBeLessThan(2);
  expectProfile(rigs[0].landmarks(), child);
  expectProfile(rigs[1].landmarks(), defaultProportions);
});
