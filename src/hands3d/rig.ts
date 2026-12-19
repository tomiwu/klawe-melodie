import {
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  SkinnedMesh,
  Vector3,
  type Bone,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { fingerChain } from "./contact";
import { palm } from "./palm";
import { lengthen, taper, volume } from "./shape";
import { knuckles, nails, skinMaterial, tint } from "./skin";
import type { Hand, Id, Output, Tip } from "../tracking/session";
import type { Joint, Side } from "../camera/types";
import { mix, type Contact, type Fusion } from "../signal/midi-fusion";

const fabric = new MeshStandardMaterial({ color: 0x263851, roughness: 0.94 });
const sleeveGeometry = new CylinderGeometry(0.96, 0.73, 3, 32);
const cuffGeometry = new CylinderGeometry(0.79, 0.76, 0.22, 32);
const knit = new MeshStandardMaterial({ color: 0x394f6d, roughness: 1 });
function sleeve() {
  const mesh = new Mesh(sleeveGeometry, fabric);
  const cuff = new Mesh(cuffGeometry, knit);
  cuff.position.y = -1.4;
  mesh.add(cuff);
  mesh.rotation.x = Math.PI / 2;
  mesh.scale.set(1.35, 1, 1.02);
  mesh.position.set(0, -0.12, 1.49);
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
  const spread = Math.abs(at(24) - at(4));
  pivot.scale.setScalar(4 / spread);
  pivot.updateMatrixWorld(true);
  return { bones, left };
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

function target(tip: Tip, contact?: Contact): Joint {
  const p = tip.measured;
  const free = {
    ...p,
    y: Math.min(0.85, p.y + 0.5) + (p.z < 0.65 ? 0.25 : 0),
  };
  return contact ? mix(free, contact.point, contact.weight) : free;
}

function shows(hand: Hand | undefined, visibility: number) {
  return hand?.tips.length === 5 && hand.state !== "lost" && visibility > 0.01;
}

type Shift = { depth: number; side: number };
const SHIFTS: Shift[] = [0, 0.1, -0.1, 0.2, -0.2, 0.3].flatMap((depth) =>
  [0, 0.05, -0.05].map((side) => ({ depth, side })),
);
const HAND_HEIGHT = 1.55;
const HAND_DEPTH = 3.6;
export const MAX_ROOT_Z = 6.2;

function position(hand: Hand, targets: Joint[], shift: Shift) {
  const center = targets
    .reduce<Vector3>((v, p) => v.add(p), new Vector3())
    .divideScalar(targets.length);
  const wrist = hand.joints[0] ?? center;
  const depth = HAND_DEPTH + shift.depth;
  center.x +=
    Math.max(-0.28, Math.min(0.28, (wrist.x - center.x) * 0.2)) + shift.side;
  center.y = HAND_HEIGHT;
  center.z = Math.min(
    (targets[0] as Joint).z + depth,
    (targets[4] as Joint).z + depth + 0.34,
    center.z + 9,
    MAX_ROOT_Z,
  );
  return center;
}

type Chain = ReturnType<typeof fingerChain>;
function miss(chains: Chain[], targets: Joint[], pressed: boolean[]) {
  return Math.max(
    0,
    ...chains.map((chain, i) =>
      pressed[i] ? chain.pad().distanceTo(targets[i] as Joint) : 0,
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
) {
  root.scale.setScalar(hand.scale / 4);
  root.position.copy(position(hand, targets, shift));
  root.quaternion.copy(palm(hand.joints));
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

function fit(
  root: Group,
  chains: Chain[],
  hand: Hand,
  targets: Joint[],
  pressed: boolean[],
) {
  let best = { shift: SHIFTS[0] as Shift, error: Infinity };
  for (const shift of SHIFTS) {
    const error = place(root, chains, hand, targets, shift, pressed);
    if (error < best.error) best = { shift, error };
    if (error < 0.02) return;
  }
  place(root, chains, hand, targets, best.shift, pressed);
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

export function bind(model: Object3D) {
  const root = new Group();
  const pivot = new Group();
  root.add(pivot, sleeve());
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
  let last: Output | undefined;
  let pads: ReturnType<typeof result> = [];
  let fade: (visibility: number) => void = () => undefined;
  function clear() {
    last = undefined;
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
      const targets = hand.tips.map((t, i) => target(t, contacts[i]));
      fit(
        root,
        chains,
        hand,
        targets,
        contacts.map((c) => c !== undefined),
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
