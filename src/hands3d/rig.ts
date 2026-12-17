import {
  CylinderGeometry,
  Group,
  Mesh,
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
  color: 0xd6997c,
  roughness: 0.68,
});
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
  mesh.scale.z = 0.78;
  mesh.position.set(0, -0.04, 1.24);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
function fingerDirection(
  target: Vector3,
  pose: Pose,
  finger: number,
  i: number,
  sign: number,
  curl: number,
) {
  const v = pose.bones[finger * 3 + i];
  const down = Math.max(0, -(v?.y ?? 0)) * pose.weight;
  const lateral = (v?.x ?? 0) * pose.weight * sign;
  if (finger === 0) {
    return target
      .set(
        -sign * (0.24 + curl * 0.21 + down * 0.09),
        -0.83,
        -0.53 + lateral * 0.25,
      )
      .normalize();
  }
  const pitch = [0.09, 0.48, 0.82][i] ?? 0;
  const angle = pitch + down * 0.28 + curl * 0.2;
  const spread = (finger - 2.35) * 0.15 + lateral * 0.24;
  return target
    .set(-sign * Math.sin(angle), -Math.cos(angle), spread * Math.cos(angle))
    .normalize();
}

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
  let curl = 0;
  const target = new Vector3(),
    temp = new Vector3();
  return (pose: Pose) => {
    curl += ((pose.finger === finger + 1 ? 1 : 0) - curl) * 0.45;
    links.forEach(({ bone, end, axis, rotation }, i) => {
      fingerDirection(target, pose, finger, i, sign, curl);
      delta.setFromUnitVectors(temp.copy(axis).normalize(), target);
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
  root.add(pivot, sleeve());
  pivot.add(model);
  const mesh = model.getObjectByProperty("isSkinnedMesh", true);
  if (!(mesh instanceof SkinnedMesh)) throw new Error("No hand skin");
  mesh.material = skin;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  const { bones, left } = orient(mesh.skeleton.bones, pivot, model);
  let shift = 0;
  const tips = bones.filter((b) => b.name.endsWith("-tip"));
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
      const lowest = Math.min(...tips.map((b) => b.getWorldPosition(tip).y));
      shift += Math.max(-0.35, Math.min(0.35, (dx - shift) * 0.45));
      root.position.x += shift;
      root.position.y += (end ? 0.13 : 0.26) - lowest;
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
