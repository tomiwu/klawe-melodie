import {
  CylinderGeometry,
  Group,
  Mesh,
  SkinnedMesh,
  Euler,
  Quaternion,
  Vector3,
  type Bone,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fingerChain } from "./contact";
import { palm } from "./palm";
import {
  LEARNED_RIG_PARAMS,
  predictHandResidual,
  smoothResidual,
} from "./learnedModel";
import { DEFAULT_THUMB, type ThumbConfig } from "./kinematics";
import { lengthen, taper, volume } from "./shape";
import { forearmMaterial, knuckles, nails, skinMaterial, tint } from "./skin";
import type { Hand, Id, Output, Tip } from "../tracking/session";
import type { Joint, Side } from "../camera/types";
import { mix, type Contact, type Fusion } from "../signal/midi-fusion";

const forearmGeometry = new CylinderGeometry(1.02, 0.84, 3.4, 32, 1, false);

export function forearm() {
  const mesh = new Mesh(forearmGeometry, forearmMaterial());
  mesh.rotation.x = Math.PI / 2;
  mesh.scale.set(1.2, 1, LEARNED_RIG_PARAMS.forearmScaleZ);
  mesh.position.set(0, -0.1, LEARNED_RIG_PARAMS.forearmOffsetZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function orient(joints: Bone[], pivot: Group, model: Object3D) {
  const left = joints[0]?.name !== "wrist";
  const bones = left ? joints.toReversed() : joints;
  const origin = bones[0]?.getWorldPosition(new Vector3()) ?? new Vector3();
  model.position.sub(origin);
  pivot.quaternion.set(0.5, 0.5, 0.5, 0.5);
  if (left) pivot.rotateY(Math.PI);
  const at = (i: number) =>
    (bones[i] as Bone).getWorldPosition(new Vector3()).x;
  const knuckleSpread = Math.abs(at(21) - at(6));
  pivot.scale.setScalar(2.0 / knuckleSpread);
  pivot.updateMatrixWorld(true);
  return { bones, left };
}

type Triple = [number, number, number];
type Quad = [number, number, number, number];

export type RigJointSnapshot = {
  name: string;
  position: Triple;
  localRotation: Quad;
  restRotation: Quad;
};

export type RigPadSnapshot = {
  finger: number;
  position: Triple;
  unreachable: boolean;
};

export type RigGeometrySnapshot = {
  side: Side;
  scale: number;
  joints: RigJointSnapshot[];
  pads: RigPadSnapshot[];
};

export function jointSnapshot(bone: Bone, rest: Quaternion): RigJointSnapshot {
  const { x, y, z } = bone.getWorldPosition(new Vector3());
  const q = bone.quaternion;
  return {
    name: bone.name,
    position: [x, y, z],
    localRotation: [q.x, q.y, q.z, q.w],
    restRotation: [rest.x, rest.y, rest.z, rest.w],
  };
}

export function padSnapshot(
  pad: ReturnType<typeof result>[number],
): RigPadSnapshot {
  return {
    finger: pad.finger,
    position: [pad.x, pad.y, pad.z],
    unreachable: pad.unreachable,
  };
}

export type RigState = { visibility?: number; fusion?: Fusion };

function contactFor(
  tip: Tip,
  output: Output,
  fusion?: Fusion,
): Contact | undefined {
  if (fusion) return fusion.contact(tip);
  const point = output.held.find(
    (d) => d.chosen?.side === tip.side && d.chosen.finger === tip.finger,
  )?.contact;
  return point ? { point, weight: 1 } : undefined;
}

const ARCH = [0.04, 0.1, 0.14, 0.1, 0.05];

export function arch(finger: number) {
  return ARCH[finger] ?? 0;
}

const DEG = Math.PI / 180;

export function thumbConfig(residual: Residual): ThumbConfig {
  const p = LEARNED_RIG_PARAMS;
  return {
    ...DEFAULT_THUMB,
    coneRad: p.thumbConeDeg * DEG,
    mcpMin: p.thumbMcpMinDeg * DEG,
    ipMin: p.thumbIpMinDeg * DEG,
    ipMax: p.thumbIpMaxDeg * DEG,
    downBias: p.thumbDownBias,
    tuck: residual.thumbTuck,
    curlBias: residual.thumbCurl,
  };
}

function nudge(residual: Residual, finger: number) {
  const dx = [residual.thumbDx, residual.indexDx, 0, 0, residual.pinkyDx][
    finger
  ];
  const dz = [
    residual.thumbDz,
    residual.indexDz,
    residual.middleDz,
    residual.ringDz,
    0,
  ][finger];
  return { dx: dx ?? 0, dz: dz ?? 0 };
}

function freeHeight(
  tip: Tip,
  finger: number,
  residual: Residual,
  arched: number,
) {
  const p = tip.measured;
  const low = p.z < 0.55;
  if (finger === 0) {
    const hover =
      p.y * 0.35 + LEARNED_RIG_PARAMS.thumbHoverY + residual.thumbDy;
    return Math.min(0.46, Math.max(0.14, hover)) + (low ? 0.12 : 0);
  }
  return (
    Math.min(0.58, Math.max(0.26, p.y * 0.45 + 0.28)) +
    (low ? 0.18 : 0) +
    arched
  );
}

function target(
  tip: Tip,
  finger: number,
  residual: Residual,
  contact?: Contact,
): Joint {
  const p = tip.measured;
  const { dx, dz } = nudge(residual, finger);
  const free = {
    ...p,
    x: p.x + dx,
    y: freeHeight(tip, finger, residual, contact ? 0 : arch(finger)),
    z: p.z + dz,
  };
  return contact ? mix(free, contact.point, contact.weight) : free;
}

function shows(hand: Hand | undefined, visibility: number) {
  return hand?.tips.length === 5 && hand.state !== "lost" && visibility > 0.01;
}

type Shift = { depth: number; side: number };
const SHIFTS: Shift[] = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75].flatMap(
  (depth) => [0, 0.08, -0.08].map((side) => ({ depth, side })),
);
const BASE_HEIGHT = 1.5;
const BASE_DEPTH = 3.85;
const BLENDS = [1, 0.5, 0];
const SHIFT_ERROR = 0.02;
const REACH_ERROR = 0.0001;
const FREE_FLOOR = 0.1;
export const MAX_ROOT_Z = 6.2;

type Residual = ReturnType<typeof predictHandResidual>;
type Pose = { height: number; depth: number; residual: Residual };

function lerp(from: number, to: number, blend: number) {
  return from + (to - from) * blend;
}

export function blendPose(residual: Residual, blend: number): Pose {
  const scaled = { ...residual };
  for (const key of Object.keys(scaled) as (keyof Residual)[])
    scaled[key] = residual[key] * blend;
  scaled.scaleMul = lerp(
    1,
    LEARNED_RIG_PARAMS.scaleMul * residual.scaleMul,
    blend,
  );
  return {
    height: lerp(BASE_HEIGHT, LEARNED_RIG_PARAMS.handHeight, blend),
    depth: lerp(BASE_DEPTH, LEARNED_RIG_PARAMS.handDepth, blend),
    residual: scaled,
  };
}

function position(hand: Hand, targets: Joint[], shift: Shift, pose: Pose) {
  const { residual } = pose;
  const center = targets
    .reduce<Vector3>((v, p) => v.add(p), new Vector3())
    .divideScalar(targets.length);
  const wrist = hand.joints[0] ?? center;
  const depth = pose.depth + shift.depth;
  center.x +=
    Math.max(-0.28, Math.min(0.28, (wrist.x - center.x) * 0.2)) +
    shift.side +
    residual.dx;
  const baseZ = Math.min(
    (targets[0] as Joint).z + depth,
    (targets[4] as Joint).z + depth + 0.34,
    center.z + 9,
    MAX_ROOT_Z,
  );
  center.y = Math.max(0.85, Math.min(2.2, pose.height + residual.dy));
  center.z = Math.min(baseZ + residual.dz, MAX_ROOT_Z);
  return center;
}

function tilt(residual: Residual) {
  return new Quaternion().setFromEuler(
    new Euler(residual.pitch, residual.yaw, residual.roll, "YXZ"),
  );
}

type Chain = ReturnType<typeof fingerChain>;

function chainMiss(chain: Chain, target: Joint, pressed: boolean) {
  const pad = chain.pad();
  return pressed ? pad.distanceTo(target) : Math.max(0, FREE_FLOOR - pad.y);
}

function miss(chains: Chain[], targets: Joint[], pressed: boolean[]) {
  return Math.max(
    0,
    ...chains.map((chain, i) =>
      chainMiss(chain, targets[i] as Joint, pressed[i] === true),
    ),
  );
}

function place(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  shift: Shift,
  pressed: boolean[],
  pose: Pose,
) {
  root.scale.setScalar((hand.scale / 4) * pose.residual.scaleMul);
  root.position.copy(position(hand, targets, shift, pose));
  root.quaternion.copy(palm(hand.joints).multiply(tilt(pose.residual)));
  root.updateMatrixWorld(true);
  chains.forEach((chain, i) => {
    chain.start(targets[i] as Joint);
  });
  root.updateMatrixWorld(true);
  for (let step = 0; step < 30; step++) {
    const changed = chains.map((chain, i) =>
      chain.correct(targets[i] as Joint),
    );
    if (!changed.some(Boolean)) break;
    root.updateMatrixWorld(true);
  }
  chains.forEach((chain) => {
    chain.settle();
  });
  root.updateMatrixWorld(true);
  return miss(chains, targets, pressed);
}

type Attempt = { shift: Shift; pose: Pose; error: number };

function search(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  pressed: boolean[],
  pose: Pose,
): Attempt {
  let best: Attempt = { shift: SHIFTS[0] as Shift, pose, error: Infinity };
  for (const shift of SHIFTS) {
    const error = place(root, chains, hand, targets, shift, pressed, pose);
    if (error < best.error) best = { shift, pose, error };
    if (error < SHIFT_ERROR) break;
  }
  return best;
}

function fit(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  pressed: boolean[],
  residual: Residual,
) {
  let best: Attempt | undefined;
  for (const blend of BLENDS) {
    const pose = blendPose(residual, blend);
    const attempt = search(root, chains, hand, targets, pressed, pose);
    if (!best || attempt.error < best.error) best = attempt;
    if (best.error < REACH_ERROR) break;
  }
  const chosen = best as Attempt;
  place(root, chains, hand, targets, chosen.shift, pressed, chosen.pose);
}

function result(side: Side, chains: Chain[], targets: Joint[]) {
  return chains.map((chain, i) => {
    const point = chain.pad();
    const { x, y, z } = point;
    return {
      side,
      finger: (i + 1) as Id["finger"],
      x,
      y,
      z,
      unreachable: point.distanceTo(targets[i] as Joint) > 0.02,
    };
  });
}

function pressedPitches(output: Output, side: Side) {
  return output.held.filter((d) => d.chosen?.side === side).map((d) => d.pitch);
}

export function bind(model: Object3D) {
  const root = new Group();
  const pivot = new Group();
  root.add(pivot, forearm());
  pivot.add(model);
  const mesh = model.getObjectByProperty("isSkinnedMesh", true) as
    SkinnedMesh | undefined;
  if (!(mesh instanceof SkinnedMesh)) throw new Error("No hand skin");
  mesh.material = skinMaterial;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const { bones, left } = orient(mesh.skeleton.bones, pivot, model);
  const side: Side = left ? "L" : "R";
  taper(mesh);
  lengthen(model);
  volume(mesh, model);
  knuckles(mesh, model);
  tint(mesh);
  nails(mesh, model);
  const chains = Array.from({ length: 5 }, (_, i) =>
    fingerChain(mesh, bones, i),
  );
  const rests = bones.map((bone) => bone.quaternion.clone());
  let last: Output | undefined;
  let smooth: Residual | undefined;
  let pads: ReturnType<typeof result> = [];
  let fade: (visibility: number) => void = () => undefined;
  function clear() {
    last = undefined;
    smooth = undefined;
    pads = [];
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.scale.setScalar(1);
    return [];
  }
  return {
    root,
    side,
    onFade(next: (visibility: number) => void) {
      fade = next;
    },
    geometrySnapshot: (): RigGeometrySnapshot => ({
      side,
      scale: root.scale.x,
      joints: bones.map((bone, i) =>
        jointSnapshot(bone, rests[i] as Quaternion),
      ),
      pads: pads.map(padSnapshot),
    }),
    directions: () =>
      Array.from({ length: 15 }, (_, i) => {
        const start = 1 + i + Math.floor(i / 3) * 2;
        const at = (n: number) =>
          (bones[n] as Bone).getWorldPosition(new Vector3());
        const { x, y, z } = at(start + 1)
          .sub(at(start))
          .normalize();
        return { x, y, z };
      }),
    apply: (output: Output | undefined, state: RigState = {}) => {
      const hand = output?.hands.find((h) => h.side === side);
      const visibility = state.visibility ?? 1;
      fade(visibility);
      root.visible = shows(hand, visibility);
      if (!output || !hand || !root.visible) return clear();
      if (last === output && !state.fusion) return pads;
      const contacts = hand.tips.map((t) =>
        contactFor(t, output, state.fusion),
      );
      smooth = smoothResidual(
        smooth,
        predictHandResidual(hand, pressedPitches(output, side)),
        LEARNED_RIG_PARAMS.temporalAlpha,
      );
      const residual = smooth;
      const targets = hand.tips.map((t, i) =>
        target(t, i, residual, contacts[i]),
      );
      (chains[0] as Chain).configure(thumbConfig(residual));
      fit(
        root,
        chains,
        hand,
        targets,
        contacts.map((c) => c !== undefined),
        residual,
      );
      last = output;
      pads = result(side, chains, targets);
      return pads;
    },
  };
}
export async function loadPair() {
  const loader = new GLTFLoader();
  return Promise.all(
    ["left", "right"].map(async (name) =>
      bind(
        (await loader.loadAsync(`${import.meta.env.BASE_URL}hands/${name}.glb`))
          .scene,
      ),
    ),
  );
}
