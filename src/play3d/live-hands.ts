import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from "three";
import { handKey, type Joint } from "../camera/types";
import type { ManoProfile } from "../hands3d/mano-profile";
import type { Pose } from "../hands3d/retarget";
import type { Calm } from "../signal/pipeline";
import type { Hand } from "../tracking/session";
import { pitchMm, toStage, toWorld } from "../world/keys";
import type { HandPatch } from "../world/refinement";
import { cloudLayer } from "./cloud";
import type { HandMode } from "./hand-mode";
import { surfaceGrip } from "./surface-grip";

type Representation = {
  mode: HandMode;
  profile?: (hand: Hand) => ManoProfile | undefined;
  patches?: HandPatch[];
};

function manoLayer() {
  const positions = new Float32Array(778 * 3);
  const attribute = new BufferAttribute(positions, 3).setUsage(
    DynamicDrawUsage,
  );
  const geometry = new BufferGeometry().setAttribute("position", attribute);
  const material = new MeshStandardMaterial({
    roughness: 0.78,
    side: DoubleSide,
    transparent: true,
  });
  const mesh = new Mesh(geometry, material);
  mesh.position.copy(toStage({ x: 0, y: 0, z: 0 }));
  mesh.scale.setScalar(1 / pitchMm);
  mesh.frustumCulled = false;
  mesh.visible = false;
  let current: ManoProfile | undefined;
  function update(
    joints: Joint[],
    opacity: number,
    enabled: boolean,
    profile = current,
  ) {
    mesh.visible = enabled && !!profile && opacity > 0;
    if (!profile || !mesh.visible) return;
    if (current?.mesh !== profile.mesh)
      geometry.setIndex(profile.mesh.faces.flat());
    current = profile;
    material.color.copy(profile.color);
    material.opacity = opacity;
    profile.binding.deform(joints, profile.scale, profile.offset, positions);
    attribute.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  return { mesh, update };
}

function handLayer() {
  const surface = manoLayer();
  const grip = surfaceGrip();
  const cloud = cloudLayer();
  const landmarks = {
    positionsMm: new Float32Array(21 * 3),
    rgb: new Uint8Array(21 * 3).fill(215),
  };
  const { points } = cloud;
  const group = new Group();
  group.add(surface.mesh, points);
  points.frustumCulled = false;
  points.material.size = 4.4;
  points.renderOrder = 5;
  let previous: HandPatch | undefined;
  function move(patch: HandPatch, joints: Joint[]) {
    if (previous !== patch) {
      cloud.update(
        { positionsMm: patch.positionsMm.slice(), rgb: patch.rgb },
        true,
      );
      previous = patch;
    }
    const delta = joints.map((joint, i) =>
      new Vector3().subVectors(joint, patch.joints[i] as Joint),
    );
    const attribute = points.geometry.getAttribute("position");
    const p = new Vector3();
    patch.indices.forEach((index, i) => {
      p.fromArray(patch.positionsMm, 3 * i).add(delta[index] as Vector3);
      attribute.setXYZ(i, p.x, p.y, p.z);
    });
    attribute.needsUpdate = true;
  }
  function select(hand: Hand, patches?: HandPatch[]) {
    if (hand.state === "stale") return previous;
    const patch = patches?.find((p) => p.key === handKey(hand));
    return patch?.indices.length ? patch : previous;
  }
  function showLandmarks(joints: Joint[]) {
    cloud.update(landmarks, true);
    const attribute = points.geometry.getAttribute("position");
    joints.forEach(({ x, y, z }, i) => attribute.setXYZ(i, x, y, z));
    attribute.needsUpdate = true;
  }
  function update(hand: Hand, opacity: number, view: Representation) {
    const joints = hand.joints.map(toWorld);
    const patch = select(hand, view.patches);
    surface.update(joints, opacity, view.mode === "mano", view.profile?.(hand));
    points.visible = !!patch || !surface.mesh.visible;
    points.material.opacity = opacity;
    if (patch) move(patch, joints);
    else if (points.visible) showLandmarks(joints);
    group.visible = opacity > 0;
    return view.mode === "procedural" ? grip(hand, patch) : hand;
  }
  function dispose() {
    group.removeFromParent();
    for (const part of [surface.mesh, points]) {
      part.geometry.dispose();
      part.material.dispose();
    }
  }
  return { group, update, dispose };
}

const identity = (hand: Hand) => `${handKey(hand)}:${hand.side}`;

function directions(joints: Joint[]) {
  const direction = new Vector3();
  return Array.from({ length: 15 }, (_, index) => {
    const i = 1 + index + Math.floor(index / 3);
    const { x, y, z } = direction
      .subVectors(joints[i + 1] as Joint, joints[i] as Joint)
      .normalize();
    return { x, y, z };
  });
}

function weight(filtered: Calm, hand: Hand) {
  return filtered.fade(hand) * filtered.visibility[hand.side];
}

function pose(filtered: Calm, hand: Hand, visible: boolean): Pose {
  const press = filtered.output?.held.findLast(
    (d) => d.chosen?.side === hand.side,
  );
  return {
    side: hand.side,
    position: hand.joints[0] as Joint,
    finger: press?.chosen?.finger ?? null,
    key: press?.contact?.x ?? null,
    weight: weight(filtered, hand),
    yaw: 0,
    roll: 0,
    bones: directions(hand.joints),
    visible,
    state: hand.state,
  };
}

export function liveHands() {
  const group = new Group();
  const layers = new Map<string, ReturnType<typeof handLayer>>();
  function obtain(key: string) {
    const existing = layers.get(key);
    if (existing) return existing;
    const layer = handLayer();
    group.add(layer.group);
    layers.set(key, layer);
    return layer;
  }
  function prune(active: Set<string>) {
    for (const [key, layer] of layers) {
      if (active.has(key)) continue;
      layer.dispose();
      layers.delete(key);
    }
  }
  function update(filtered: Calm, opacity: number, view: Representation) {
    const active = new Set<string>();
    const hands = filtered.output?.hands.map((hand) => {
      const key = identity(hand);
      active.add(key);
      return obtain(key).update(
        hand,
        (weight(filtered, hand) * opacity) / 100,
        view,
      );
    });
    prune(active);
    if (filtered.output && hands) return { ...filtered.output, hands };
  }
  function poses(filtered: Calm) {
    return (filtered.output?.hands ?? []).map((hand) =>
      pose(
        filtered,
        hand,
        group.visible && !!layers.get(identity(hand))?.group.visible,
      ),
    );
  }
  function reset() {
    prune(new Set());
  }
  return { group, update, poses, reset };
}
