import {
  CylinderGeometry,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
  SphereGeometry,
  Vector3,
} from "three";
import type { Side } from "../camera/types";

export interface AlignedHand {
  side: Side;
  joints: Vector3[];
}

const tips = [4, 8, 12, 16, 20];
const edges: [number, number][] = [
  [5, 9],
  [9, 13],
  [13, 17],
];
for (const end of tips) {
  edges.push([0, end - 3]);
  for (let i = end - 3; i < end; i++) edges.push([i, i + 1]);
}

function material(color: number) {
  return new MeshBasicMaterial({
    color,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
}

function skeleton(color: number) {
  const bones = new InstancedMesh(
    new CylinderGeometry(0.047, 0.047, 1, 8),
    material(color),
    edges.length,
  );
  const dots = new InstancedMesh(
    new SphereGeometry(0.135, 12, 8),
    material(0xffffff),
    tips.length,
  );
  const root = new Group();
  root.add(bones, dots);
  root.visible = false;
  bones.frustumCulled = dots.frustumCulled = false;
  bones.renderOrder = 6;
  dots.renderOrder = 7;
  const transform = new Object3D();
  const up = new Vector3(0, 1, 0);
  const axis = new Vector3();
  function update(joints?: Vector3[]) {
    root.visible = joints?.length === 21;
    if (!joints || !root.visible) return;
    const at = (index: number) => joints[index] as Vector3;
    edges.forEach(([start, end], index) => {
      const a = at(start);
      const b = at(end);
      axis.subVectors(b, a);
      transform.position.lerpVectors(a, b, 0.5);
      transform.scale.y = axis.length();
      transform.quaternion.setFromUnitVectors(up, axis.normalize());
      transform.updateMatrix();
      bones.setMatrixAt(index, transform.matrix);
    });
    tips.forEach((tip, index) => {
      dots.setMatrixAt(index, transform.matrix.makeTranslation(at(tip)));
    });
    bones.instanceMatrix.needsUpdate = dots.instanceMatrix.needsUpdate = true;
  }
  return { root, bones, dots, update };
}

export function skeletonOverlay() {
  const L = skeleton(0x00d9ff);
  const R = skeleton(0xe43177);
  const group = new Group();
  group.add(L.root, R.root);
  function update(hands: AlignedHand[]) {
    L.update(hands.find((hand) => hand.side === "L")?.joints);
    R.update(hands.find((hand) => hand.side === "R")?.joints);
  }
  return { group, L, R, update };
}
