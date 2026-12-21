import {
  Group,
  SkinnedMesh,
  Euler,
  Quaternion,
  Vector3,
  type Bone,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { tracePose } from "./anatomy";
import { fingerChain } from "./contact";
import { control, type HandControl } from "./controller";
import {
  LEARNED_RIG_PARAMS,
  predictHandResidual,
  smoothResidual,
} from "./learnedModel";
import { clamp, DEFAULT_THUMB, type ThumbConfig } from "./kinematics";
import { extendWrist, lengthen, taper, volume } from "./shape";
import { knuckles, nails, tint } from "./skin";
import { defaultProportions } from "../tracking/anatomical-span";
import type { Hand, Id, Output, Tip } from "../tracking/session";
import type { Joint, Side } from "../camera/types";
import { blackRise } from "../play3d/keyboard";
import { pitchMm } from "../world/keys";
import { mix, type Contact, type Fusion } from "../signal/midi-fusion";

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
  const point = (i: number) =>
    (bones[i] as Bone).getWorldPosition(new Vector3());
  const palmArea =
    point(6).distanceTo(point(21)) *
    point(0).distanceTo(point(11)) *
    pitchMm ** 2;
  return { bones, left, palmArea };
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

export type RigState = {
  visibility?: number;
  fusion?: Fusion;
  trace?: boolean;
};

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

const ARCH = [0.02, 0.04, 0.06, 0.04, 0.02];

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
  const clearance = blackRise * clamp((0.95 - p.z) / 0.4, [0, 1]);
  if (finger === 0) {
    const hover =
      p.y * 0.35 + LEARNED_RIG_PARAMS.thumbHoverY + residual.thumbDy;
    return clamp(hover, [0.14, 0.46]) + clearance;
  }
  return Math.min(0.58, Math.max(0.12, p.y * 0.55 + 0.12)) + clearance + arched;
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
  return contact ? attract(free, contact) : free;
}

function attract(free: Joint, contact: Contact): Joint {
  const at = mix(free, contact.point, contact.weight);
  if (contact.height === undefined) return at;
  return { ...at, y: free.y + (contact.point.y - free.y) * contact.height };
}

function shows(hand: Hand | undefined, visibility: number) {
  return hand?.tips.length === 5 && hand.state !== "lost" && visibility > 0.01;
}

type Shift = { depth: number; side: number; lift?: number };
const ORIGIN: Shift = { depth: 0, side: 0 };
const SHIFTS: Shift[] = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75]
  .flatMap((depth) => [0, 0.08, -0.08].map((side) => ({ depth, side })))
  .slice(1);
const BASE_HEIGHT = 1.5;
const BASE_DEPTH = 3.85;
const BLENDS = [1, 0.5, 0];
const SHIFT_ERROR = 0.004;
const FREE_FLOOR = 0.1;
const MIDDLE_REACH = 5.55;
export const MAX_ROOT_Z = 6.2;

type Residual = ReturnType<typeof predictHandResidual>;
type Pose = { height: number; depth: number; residual: Residual };
type Command = Pose & { channels: HandControl };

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

function wristHeight(pose: Command, shift: Shift) {
  const { arch, wrist } = pose.channels;
  const lift = clamp(wrist.y - pose.height, [0, 0.65]);
  return clamp(
    pose.height +
      pose.residual.dy +
      arch * 0.25 +
      lift * 0.6 +
      (shift.lift ?? 0),
    [0.95, 2.65],
  );
}

function position(
  hand: Hand,
  targets: Joint[],
  shift: Shift,
  pose: Command,
  scale: number,
) {
  const { residual } = pose;
  const center = targets
    .reduce<Vector3>((v, p) => v.add(p), new Vector3())
    .divideScalar(targets.length);
  const wrist = hand.joints[0] ? pose.channels.wrist : center;
  const limit = clamp(pose.channels.wrist.z, [MAX_ROOT_Z, 7.5]);
  const depth = pose.depth;
  center.x +=
    clamp((wrist.x - center.x) * 0.33, [-0.6, 0.6]) +
    clamp(residual.dx, [-0.32, 0.32]) +
    shift.side;
  const baseZ = Math.min(
    (targets[0] as Joint).z + depth,
    (targets[4] as Joint).z + depth + 0.34,
    center.z + 9,
    limit,
  );
  center.y = wristHeight(pose, shift);
  const archDepth =
    hand.joints.length === 21
      ? (targets[2] as Joint).z + MIDDLE_REACH * scale
      : 0;
  const restDepth = clamp(baseZ + residual.dz, [archDepth, limit]);
  center.z = Math.min(restDepth + shift.depth, limit);
  return center;
}

function tilt(residual: Residual) {
  return new Quaternion().setFromEuler(
    new Euler(residual.pitch, residual.yaw, residual.roll, "YXZ"),
  );
}

type Chain = ReturnType<typeof fingerChain>;

function traceHand(
  root: Group,
  chains: Chain[],
  channels: Pick<HandControl, "wrist" | "orientation">,
  measured: Vector3[][],
  contacts: (Contact | undefined)[],
  scale: number,
) {
  root.scale.setScalar(scale);
  root.position.copy(channels.wrist);
  root.quaternion.copy(channels.orientation);
  root.updateMatrixWorld(true);
  return chains.map((chain, i) =>
    chain.trace(measured[i] as Vector3[], contacts[i]),
  );
}

function teacherPress(
  root: Group,
  hand: Hand,
  pads: Vector3[],
  fusion: Fusion,
) {
  for (const [i, tip] of hand.tips.entries()) {
    const contact = fusion.contact(tip);
    if (!contact) continue;
    const shift = new Vector3()
      .subVectors(contact.point, pads[i] as Vector3)
      .multiplyScalar(contact.weight);
    root.position.add(shift);
    root.updateMatrixWorld(true);
    for (const pad of pads) pad.add(shift);
    return;
  }
}

function renderPose(
  root: Group,
  chains: Chain[],
  hand: Hand,
  palmArea: number,
  state: RigState,
) {
  const channels = tracePose(hand);
  const { widthMm, lengthMm } = hand.profile ?? defaultProportions;
  const scale = Math.sqrt((widthMm * lengthMm) / palmArea);
  const goals = traceHand(root, chains, channels, channels.measured, [], scale);
  if (!state.trace && state.fusion)
    teacherPress(root, hand, goals, state.fusion);
  return result(hand.side, chains, goals);
}

function chainMiss(chain: Chain, target: Joint, pressed: boolean) {
  const pad = chain.pad();
  return pressed ? pad.distanceTo(target) : Math.max(0, FREE_FLOOR - pad.y);
}

function misses(chains: Chain[], targets: Joint[], pressed: boolean[]) {
  return chains.map((chain, i) =>
    chainMiss(chain, targets[i] as Joint, pressed[i] === true),
  );
}

function wideChord(targets: Joint[], pressed: boolean[], finger: number) {
  const tip = targets[finger] as Joint;
  return (
    pressed[finger] &&
    targets.some(
      (other, i) =>
        pressed[i] && Math.abs(other.x - tip.x) > 1.35 * Math.abs(i - finger),
    )
  );
}

function place(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  shift: Shift,
  pressed: boolean[],
  pose: Command,
) {
  const scale = hand.profile ? hand.profile.widthMm / 48 : 1.12;
  root.scale.setScalar(scale);
  root.position.copy(position(hand, targets, shift, pose, scale));
  root.quaternion.copy(pose.channels.orientation).multiply(tilt(pose.residual));
  root.updateMatrixWorld(true);
  chains.forEach((chain, i) => {
    chain.size(hand.profile, scale);
    chain.start(
      targets[i] as Joint,
      wideChord(targets, pressed, i),
      pose.channels.fingers[i - 1],
    );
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
  const errors = misses(chains, targets, pressed);
  const thumbError = (chains[0] as Chain).distalError(hand.joints[3]);
  return { shift, pose, errors, error: Math.max(...errors), thumbError };
}

type Attempt = ReturnType<typeof place>;

function correction(
  chains: Chain[],
  targets: Joint[],
  pressed: boolean[],
  shift: Shift,
) {
  const delta = new Vector3();
  for (const [i, chain] of chains.entries()) {
    if (!pressed[i]) continue;
    const offset = new Vector3().copy(targets[i] as Joint).sub(chain.pad());
    if (offset.lengthSq() > delta.lengthSq()) delta.copy(offset);
  }
  return {
    side: clamp(shift.side + delta.x, [-1, 1]),
    depth: clamp(shift.depth + delta.z, [-2.25, 0.9]),
    lift: clamp((shift.lift ?? 0) + delta.y, [-0.45, 0.45]),
  };
}

function approach(
  evaluate: (shift: Shift) => Attempt,
  adjust: (shift: Shift) => Shift,
) {
  let best = evaluate(ORIGIN);
  for (let step = 0; step < 6 && best.error >= SHIFT_ERROR; step++) {
    const attempt = evaluate(adjust(best.shift));
    if (attempt.error >= best.error) break;
    best = attempt;
  }
  return best;
}

function search(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  pressed: boolean[],
  pose: Command,
): Attempt {
  const evaluate = (shift: Shift) =>
    place(root, chains, hand, targets, shift, pressed, pose);
  let best = approach(evaluate, (shift) =>
    correction(chains, targets, pressed, shift),
  );
  for (const shift of SHIFTS) {
    if (best.error < SHIFT_ERROR) break;
    const attempt = evaluate(shift);
    if (attempt.error < best.error) best = attempt;
  }
  return best;
}

function improvesReach(trial: Attempt, best: Attempt) {
  return (
    trial.error < best.error &&
    trial.thumbError <= best.thumbError &&
    trial.errors.every(
      (error, i) => error <= Math.max(SHIFT_ERROR, best.errors[i] as number),
    )
  );
}

function pivotWrist(
  initial: Attempt,
  pressed: boolean[],
  evaluate: (pose: Command, shift: Shift) => Attempt,
) {
  if (!needsPivot(initial.error, pressed)) return initial;
  const { pose, shift } = initial;
  let best = initial;
  for (const angle of [-2, 2, -5, 5, -8, 8]) {
    const yaw = pose.residual.yaw + angle * DEG;
    const turned = { ...pose, residual: { ...pose.residual, yaw } };
    const trial = evaluate(turned, shift);
    if (improvesReach(trial, best)) best = trial;
  }
  return best;
}

function needsPivot(error: number, pressed: boolean[]) {
  return error >= 0.04 && error <= 0.5 && pressed.filter(Boolean).length > 1;
}

function fit(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  pressed: boolean[],
  residual: Residual,
  channels: HandControl,
) {
  let best: Attempt | undefined;
  for (const blend of BLENDS) {
    const pose = { ...blendPose(residual, blend), channels };
    const attempt = search(root, chains, hand, targets, pressed, pose);
    if (!best || attempt.error < best.error) best = attempt;
    if (best.error < SHIFT_ERROR) return;
  }
  const chosen = pivotWrist(best as Attempt, pressed, (pose, shift) =>
    place(root, chains, hand, targets, shift, pressed, pose),
  );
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

function thumbDirection(hand: Hand, opposition: number) {
  const mcp = hand.joints[2];
  const tip = hand.joints[4];
  if (!mcp || !tip) return undefined;
  const axis = new Vector3(tip.x - mcp.x, 0, tip.z - mcp.z);
  return axis.length() > 0.25
    ? new Vector3(Math.sin(opposition), 0, -Math.cos(opposition))
    : undefined;
}

function inwardBend(hand: Hand) {
  const ip = hand.joints[3];
  const tip = hand.joints[4];
  if (!ip || !tip) return 0;
  const inward = (tip.x - ip.x) * (hand.side === "R" ? 1 : -1);
  return clamp(inward / 0.1, [0, 1]);
}

export function bind(model: Object3D) {
  const root = new Group();
  const pivot = new Group();
  root.add(pivot);
  pivot.add(model);
  const mesh = model.getObjectByProperty("isSkinnedMesh", true) as
    SkinnedMesh | undefined;
  if (!(mesh instanceof SkinnedMesh)) throw new Error("No hand skin");
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const { bones, left, palmArea } = orient(mesh.skeleton.bones, pivot, model);
  const side: Side = left ? "L" : "R";
  taper(mesh);
  lengthen(model);
  volume(mesh, model);
  extendWrist(mesh);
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
  function legacy(output: Output, hand: Hand, state: RigState) {
    const contacts = hand.tips.map((t) => contactFor(t, output, state.fusion));
    smooth = smoothResidual(
      smooth,
      predictHandResidual(hand, pressedPitches(output, side)),
      LEARNED_RIG_PARAMS.temporalAlpha,
    );
    const residual = smooth;
    const channels = control(
      hand,
      residual.thumbTuck,
      residual.thumbCurl,
      state.trace,
    );
    if (channels.measured && hand.profile) {
      const { widthMm, lengthMm } = hand.profile;
      const scale = Math.sqrt((widthMm * lengthMm) / palmArea);
      const goals = traceHand(
        root,
        chains,
        channels,
        channels.measured,
        contacts,
        scale,
      );
      return result(side, chains, goals);
    }
    const targets = hand.tips.map((t, i) =>
      target(t, i, residual, contacts[i]),
    );
    (chains[0] as Chain).configure(
      thumbConfig({
        ...residual,
        thumbTuck: channels.thumb.tuck,
        thumbCurl: channels.thumb.curl,
      }),
      thumbDirection(hand, channels.thumb.opposition),
      hand.joints[1],
      contacts[0]?.weight,
      inwardBend(hand),
    );
    fit(
      root,
      chains,
      hand,
      targets,
      contacts.map((c) => c !== undefined),
      residual,
      channels,
    );
    return result(side, chains, targets);
  }
  function drive(output: Output, hand: Hand, state: RigState) {
    if (state.trace || "teacher" in hand) {
      last = undefined;
      return renderPose(root, chains, hand, palmArea, state);
    }
    if (last === output && !state.fusion) return pads;
    last = output;
    return legacy(output, hand, state);
  }
  function display(hand: Hand | undefined, visibility = 1) {
    fade(visibility);
    root.visible = shows(hand, visibility);
  }
  return {
    root,
    side,
    onFade(next: (visibility: number) => void) {
      fade = next;
    },
    landmarks: () =>
      bones
        .filter((_, index) => index === 0 || index % 5 !== 0)
        .map((bone) => bone.getWorldPosition(new Vector3())),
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
      display(hand, state.visibility);
      if (!output || !hand || !root.visible) return clear();
      pads = drive(output, hand, state);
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
