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
  function update(joints: Joint[], opacity: number, profile?: ManoProfile) {
    mesh.visible = !!profile && opacity > 0.01;
    if (!profile) return;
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
  const cloud = cloudLayer();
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
  function update(
    hand: Hand,
    opacity: number,
    patch?: HandPatch,
    profile?: ManoProfile,
  ) {
    const joints = hand.joints.map(toWorld);
    surface.update(joints, opacity, profile);
    points.visible = !!patch?.indices.length;
    points.material.opacity = opacity;
    if (patch) move(patch, joints);
    group.visible = points.visible || surface.mesh.visible;
  }
  function dispose() {
    group.removeFromParent();
    for (const part of [surface.mesh, points]) {
      part.geometry.dispose();
      part.material.dispose();
    }
  }
  function select(hand: Hand, patches?: HandPatch[]) {
    if (!patches) {
      previous = undefined;
      return;
    }
    if (hand.state === "stale") return previous;
    return patches.find((p) => p.key === handKey(hand));
  }
  return { group, update, select, dispose };
}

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
  function update(
    filtered: Calm,
    opacity: number,
    patches?: HandPatch[],
    profile?: (hand: Hand) => ManoProfile | undefined,
  ) {
    const active = new Set<string>();
    for (const hand of filtered.output?.hands ?? []) {
      const key = handKey(hand);
      const layer = obtain(key);
      active.add(key);
      const patch = layer.select(hand, patches);
      const model = hand.cloudAnchored ? profile?.(hand) : undefined;
      layer.update(
        hand,
        (weight(filtered, hand) * opacity) / 100,
        patch,
        model,
      );
    }
    for (const [key, layer] of layers) {
      if (active.has(key)) continue;
      layer.dispose();
      layers.delete(key);
    }
  }
  function poses(filtered: Calm) {
    return (filtered.output?.hands ?? []).map((hand) =>
      pose(
        filtered,
        hand,
        group.visible && !!layers.get(handKey(hand))?.group.visible,
      ),
    );
  }
  return { group, update, poses };
}
