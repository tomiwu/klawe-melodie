import {
  BufferAttribute,
  Color,
  DataTexture,
  RepeatWrapping,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  Vector3,
  type Object3D,
  type SkinnedMesh,
} from "three";
import { vertex } from "./contact";

function grain(size: number) {
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number) => {
    const h = Math.sin(
      ((x + size) % size) * 127.1 + ((y + size) % size) * 311.7,
    );
    return (h * 43758.5453) % 1;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const fine = Math.abs(hash(x, y));
      const soft =
        (Math.abs(hash(x >> 2, y >> 2)) +
          Math.abs(hash((x >> 2) + 1, y >> 2))) /
        2;
      const i = (y * size + x) * 4;
      data[i] = 110 + fine * 60 + soft * 40;
      data[i + 1] = 150 + soft * 70 - fine * 30;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(6, 6);
  texture.needsUpdate = true;
  return texture;
}
const detail = grain(128);

export const skinMaterial = new MeshPhysicalMaterial({
  vertexColors: true,
  bumpMap: detail,
  bumpScale: 0.6,
  roughnessMap: detail,
  roughness: 0.56,
  envMapIntensity: 0.35,
  sheen: 0.25,
  sheenRoughness: 0.48,
  sheenColor: new Color(0xffb599),
  clearcoat: 0.04,
  clearcoatRoughness: 0.45,
  emissive: new Color(0x160704),
});
export function forearmMaterial() {
  return new MeshPhysicalMaterial({
    color: 0xc28162,
    roughness: 0.56,
    envMapIntensity: 0.35,
    sheen: 0.22,
    sheenRoughness: 0.52,
    sheenColor: new Color(0xffb599),
    clearcoat: 0.06,
    clearcoatRoughness: 0.45,
    emissive: new Color(0x160704),
  });
}
const nailMaterial = new MeshPhysicalMaterial({
  color: 0xf6d8cc,
  roughness: 0.24,
  clearcoat: 0.72,
  clearcoatRoughness: 0.16,
});
const nailGeometry = new SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, 1.15);

const NAMES = [
  "thumb",
  "index-finger",
  "middle-finger",
  "ring-finger",
  "pinky-finger",
];
const tones = {
  base: new Color(0xc28162),
  palm: new Color(0xd19474),
  tip: new Color(0xba6f57),
  knuckle: new Color(0xad6850),
};

function concavity(mesh: SkinnedMesh) {
  const position = mesh.geometry.getAttribute("position");
  const normal = mesh.geometry.getAttribute("normal");
  const index = mesh.geometry.getIndex();
  const count = position.count;
  const sum = Array.from({ length: count }, () => new Vector3());
  const hits = new Array<number>(count).fill(0);
  const at = (i: number) => new Vector3().fromBufferAttribute(position, i);
  const faces = index ? Array.from(index.array) : sum.map((_, i) => i);
  for (let f = 0; f + 2 < faces.length; f += 3)
    for (let k = 0; k < 3; k++) {
      const a = faces[f + k] as number;
      for (const b of [faces[f + ((k + 1) % 3)], faces[f + ((k + 2) % 3)]]) {
        (sum[a] as Vector3).add(at(b as number));
        hits[a] = (hits[a] as number) + 1;
      }
    }
  return sum.map((s, i) => {
    const mean = s.divideScalar(Math.max(1, hits[i] as number));
    const n = new Vector3().fromBufferAttribute(normal, i);
    return mean.sub(at(i)).dot(n);
  });
}

function dominant(mesh: SkinnedMesh, i: number) {
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  let best = 0;
  for (let k = 1; k < 4; k++)
    if (weights.getComponent(i, k) > weights.getComponent(i, best)) best = k;
  return {
    name: mesh.skeleton.bones[joints.getComponent(i, best)]?.name ?? "",
    weight: weights.getComponent(i, best),
  };
}

function crease(name: string, weight: number) {
  const shared = Math.max(0, Math.min(1, (0.9 - weight) / 0.35));
  return name.includes("phalanx") ? 1 - 0.28 * shared : 1;
}

export function tint(mesh: SkinnedMesh) {
  const count = mesh.geometry.getAttribute("position").count;
  const depth = concavity(mesh);
  const scale = Math.max(...depth.map(Math.abs), 1e-6);
  const points = Array.from({ length: count }, (_, i) => vertex(mesh, i));
  const low = Math.min(...points.map((p) => p.y));
  const high = Math.max(...points.map((p) => p.y));
  const near = Math.min(...points.map((p) => p.z));
  const far = Math.max(...points.map((p) => p.z));
  const colors = new Float32Array(count * 3);
  const color = new Color();
  for (let i = 0; i < count; i++) {
    const { name, weight } = dominant(mesh, i);
    const height = ((points[i] as Vector3).y - low) / (high - low);
    color.copy(tones.base).lerp(tones.palm, Math.max(0, 0.55 - height));
    if (name.endsWith("distal")) color.lerp(tones.tip, 0.55);
    if (name.endsWith("proximal") && height > 0.5)
      color.lerp(tones.knuckle, 0.35);
    const wrist = ((points[i] as Vector3).z - near) / (far - near);
    color.multiplyScalar(1 - 0.22 * Math.max(0, wrist - 0.6) * 2.5);
    color.multiplyScalar(crease(name, weight));
    const occlusion = Math.max(0, (depth[i] as number) / scale);
    color.multiplyScalar(1 - 0.5 * Math.min(1, occlusion * 3));
    color.toArray(colors, i * 3);
  }
  mesh.geometry.setAttribute("color", new BufferAttribute(colors, 3));
}

export function knuckles(mesh: SkinnedMesh, model: Object3D) {
  model.updateMatrixWorld(true);
  const position = mesh.geometry.getAttribute("position");
  const normal = mesh.geometry.getAttribute("normal");
  const joints = NAMES.slice(1).flatMap((finger) => {
    const bone = model.getObjectByName(`${finger}-phalanx-proximal`);
    return bone ? [bone.getWorldPosition(new Vector3())] : [];
  });
  const gap = (joints[0] as Vector3).distanceTo(joints[1] as Vector3);
  const scale = new Vector3().setFromMatrixScale(mesh.matrixWorld).x;
  for (let i = 0; i < position.count; i++) {
    const p = vertex(mesh, i);
    const lift = joints.reduce((sum, k) => {
      const d = p.distanceTo(k) / (gap * 0.62);
      return p.y > k.y && d < 1 ? sum + (1 - d) ** 2 : sum;
    }, 0);
    if (lift === 0) continue;
    const n = new Vector3().fromBufferAttribute(normal, i);
    const amount = (Math.min(1, lift) * gap * 0.16) / scale;
    position.setXYZ(
      i,
      position.getX(i) + n.x * amount,
      position.getY(i) + n.y * amount,
      position.getZ(i) + n.z * amount,
    );
  }
  position.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}

function nail(mesh: SkinnedMesh, distal: Object3D, tip: Object3D) {
  const d = distal.getWorldPosition(new Vector3());
  const t = tip.getWorldPosition(new Vector3());
  const axis = t.clone().sub(d);
  const length = axis.length();
  axis.normalize();
  const count = mesh.geometry.getAttribute("position").count;
  const points = Array.from({ length: count }, (_, i) =>
    vertex(mesh, i),
  ).filter((p) => {
    const along = p.clone().sub(d).dot(axis);
    return along > length * 0.2 && along < length * 0.95;
  });
  const close = points.filter(
    (p) => p.clone().sub(d).projectOnPlane(axis).length() < length * 0.9,
  );
  if (close.length < 4) return undefined;
  const center = close
    .reduce((a, p) => a.add(p), new Vector3())
    .divideScalar(close.length);
  const up = new Vector3(0, 1, 0).projectOnPlane(axis).normalize();
  const top = Math.max(...close.map((p) => p.clone().sub(center).dot(up)));
  const width = Math.max(
    ...close.map((p) =>
      Math.abs(p.clone().sub(center).dot(up.clone().cross(axis))),
    ),
  );
  const side = up.clone().cross(axis);
  const shell = new Mesh(nailGeometry, nailMaterial);
  shell.position
    .copy(center)
    .addScaledVector(up, top * 0.72)
    .addScaledVector(axis, length * 0.12);
  shell.quaternion.setFromRotationMatrix(
    new Matrix4().makeBasis(side, up, axis),
  );
  shell.scale.set(width * 0.78, top * 0.35, length * 0.38);
  shell.castShadow = false;
  shell.name = "nail";
  distal.attach(shell);
  return shell;
}

export function nails(mesh: SkinnedMesh, model: Object3D) {
  model.updateMatrixWorld(true);
  return NAMES.flatMap((finger) => {
    const distal = model.getObjectByName(`${finger}-phalanx-distal`);
    const tip = model.getObjectByName(`${finger}-tip`);
    if (!distal || !tip) return [];
    const shell = nail(mesh, distal, tip);
    return shell ? [shell] : [];
  });
}
