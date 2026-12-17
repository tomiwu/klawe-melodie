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
function chain(bones: Bone[], finger: number) {
  const start = finger * 5 + (finger ? 1 : 0) + 1;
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
  const target = new Vector3(),
    turn = new Quaternion(),
    temp = new Vector3();
  return (pose: Pose) => {
    links.forEach(({ bone, end, axis, rotation }, i) => {
      const v = pose.bones.at(finger * 3 + i);
      if (!v) return;
      target.set(v.y, v.z, v.x).normalize();
      turn.setFromUnitVectors(temp.copy(axis).normalize(), target);
      delta.identity().slerp(turn, pose.weight * (finger === 0 ? 0.27 : 0.58));
      bone.quaternion.copy(rotation).premultiply(delta);
      end.position
        .copy(bone.position)
        .add(temp.copy(axis).applyQuaternion(delta));
    });
  };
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
  const bones: Bone[] = mesh.skeleton.bones;
  const origin = bones[0]?.getWorldPosition(new Vector3()) ?? new Vector3();
  model.position.sub(origin);
  pivot.quaternion.set(0.5, 0.5, 0.5, 0.5);
  pivot.scale.setScalar(28);
  const fingers = Array.from({ length: 5 }, (_, i) => chain(bones, i));
  return {
    root,
    apply: (pose: Pose) => {
      root.position.copy(pose.position);
      root.rotation.set(-0.035, -pose.yaw * 0.45, pose.roll * 0.5);
      for (const move of fingers) move(pose);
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
