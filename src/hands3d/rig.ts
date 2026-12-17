import {
  DoubleSide,
  Group,
  MeshStandardMaterial,
  Quaternion,
  SkinnedMesh,
  Vector3,
  type Bone,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Pose } from "./retarget";

const skin = new MeshStandardMaterial({
  color: 0xefaf89,
  roughness: 0.52,
  side: DoubleSide,
});
function chain(bones: Bone[], finger: number, sign: number) {
  const start = finger * 5 + 1;
  const joints = bones.slice(start, start + 4);
  const links = joints.slice(1).map((end, i) => {
    const bone = joints[i] as Bone;
    return {
      bone,
      end,
      axis: end.position.clone().sub(bone.position),
      rotation: bone.quaternion.clone(),
    };
  });
  const delta = new Quaternion();
  const bend = new Quaternion(),
    axisX = new Vector3(0, 0, sign);
  let curl = 0;
  const target = new Vector3(),
    turn = new Quaternion(),
    temp = new Vector3();
  return (pose: Pose) => {
    curl += ((pose.finger === finger + 1 ? 1 : 0) - curl) * 0.45;
    links.forEach(({ bone, end, axis, rotation }, i) => {
      const v = pose.bones.at(finger * 3 + i);
      if (!v) return;
      target.set(sign * v.y, v.z, sign * v.x).normalize();
      turn.setFromUnitVectors(temp.copy(axis).normalize(), target);
      delta.identity().slerp(turn, pose.weight * (finger === 0 ? 0.27 : 0.58));
      delta.premultiply(
        bend.setFromAxisAngle(axisX, -curl * (0.17 + i * 0.095)),
      );
      bone.quaternion.copy(rotation).premultiply(delta);
      end.position
        .copy(bone.position)
        .add(temp.copy(axis).applyQuaternion(delta));
    });
  };
}

function orient(joints: Bone[], pivot: Group, model: Object3D) {
  const left = joints[0]?.name !== "wrist";
  const bones = left ? joints.toReversed() : joints;
  const origin = bones[0]?.getWorldPosition(new Vector3()) ?? new Vector3();
  model.position.sub(origin);
  pivot.quaternion.set(0.5, 0.5, 0.5, 0.5);
  if (left) pivot.rotateY(Math.PI);
  pivot.scale.setScalar(23);
  return { bones, left };
}
export function bind(model: Object3D) {
  const root = new Group();
  const pivot = new Group();
  root.add(pivot);
  pivot.add(model);
  const mesh = model.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("No hand skin");
  mesh.material = skin;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  const { bones, left } = orient(mesh.skeleton.bones, pivot, model);
  let shift = 0,
    lift = 0;
  const tip = new Vector3();
  const fingers = Array.from({ length: 5 }, (_, i) =>
    chain(bones, i, left ? -1 : 1),
  );
  return {
    root,
    apply: (pose: Pose) => {
      root.position.copy(pose.position);
      root.rotation.set(-0.035, -pose.yaw * 0.45, pose.roll * 0.5);
      for (const move of fingers) move(pose);
      const end = pose.finger ? bones[pose.finger * 5 - 1] : null;
      end?.getWorldPosition(tip);
      const dx =
        pose.key === null ? 0 : Math.max(-0.8, Math.min(0.8, pose.key - tip.x));
      const dy = end ? Math.max(-0.5, Math.min(0.45, 0.05 - tip.y)) : 0;
      shift += Math.max(-0.35, Math.min(0.35, (dx - shift) * 0.45));
      lift += (dy - lift) * 0.45;
      root.position.x += shift;
      root.position.y += lift;
      Object.assign(pose.position, root.position);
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
