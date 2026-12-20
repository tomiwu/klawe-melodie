import {
  BoxGeometry,
  type BufferGeometry,
  type Material,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  type Object3D,
} from "three";
import type { Joint } from "../camera/types";

export interface BoxSpec {
  name: string;
  min: Joint;
  max: Joint;
  color: number;
}

export interface PanelSpec {
  name: string;
  center: Joint;
  width: number;
  height: number;
  rotation: Joint;
  color: number;
}

export function shade(color: number, factor: number) {
  const channel = (shift: number) =>
    Math.min(255, Math.round(((color >> shift) & 255) * factor));
  return (channel(16) << 16) + (channel(8) << 8) + channel(0);
}

function material(color: number) {
  return new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05 });
}

export function boxMesh({ name, min, max, color }: BoxSpec) {
  const mesh = new Mesh(
    new BoxGeometry(max.x - min.x, max.y - min.y, max.z - min.z),
    material(color),
  );
  mesh.name = name;
  mesh.position.set(
    (min.x + max.x) / 2,
    (min.y + max.y) / 2,
    (min.z + max.z) / 2,
  );
  mesh.receiveShadow = true;
  return mesh;
}

export function panelMesh(spec: PanelSpec) {
  const { center, rotation } = spec;
  const mesh = new Mesh(
    new PlaneGeometry(spec.width, spec.height),
    material(spec.color),
  );
  mesh.name = spec.name;
  mesh.position.set(center.x, center.y, center.z);
  mesh.rotation.set(rotation.x, rotation.y, rotation.z);
  return mesh;
}

export function disposeTree(root: Object3D) {
  root.traverse((node) => {
    if (!(node instanceof Mesh || node instanceof Points)) return;
    const geometry = node.geometry as BufferGeometry;
    geometry.dispose();
    const list = node.material as Material | Material[];
    for (const item of Array.isArray(list) ? list : [list]) item.dispose();
  });
}
