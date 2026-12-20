import {
  Float32BufferAttribute,
  Uint16BufferAttribute,
  Vector3,
  type SkinnedMesh,
} from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { vertex } from "./contact";

const CUT = new Vector3(0, 0.35, 1);
const PROFILE = [
  [0.81, 0.98, 0.95],
  [1.1, 0.94, 0.91],
  [1.42, 0.91, 0.9],
  [1.65, 0.88, 0.88],
  [1.84, 0.82, 0.83],
  [2, 0.71, 0.73],
  [2.12, 0.55, 0.58],
  [2.2, 0.37, 0.4],
  [2.24, 0.18, 0.2],
] as const;

export function weldSkin(mesh: SkinnedMesh) {
  const geometry = mesh.geometry.clone();
  geometry.deleteAttribute("uv");
  geometry.deleteAttribute("normal");
  mesh.geometry = mergeVertices(geometry, 1e-6);
  mesh.geometry.computeVertexNormals();
}

function rimOf(mesh: SkinnedMesh) {
  const count = mesh.geometry.getAttribute("position").count;
  return Array.from({ length: count }, (_, i) => {
    const p = vertex(mesh, i);
    return { i, p, angle: Math.atan2(p.y, p.x) };
  })
    .filter(({ p }) => p.dot(CUT) > 0.42)
    .sort((a, b) => a.angle - b.angle);
}

function openWrist(mesh: SkinnedMesh, rim: number[]) {
  const index = mesh.geometry.getIndex();
  if (!index) throw new Error("The hand must have indexed faces");
  const edge = new Set(rim);
  const faces: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (!face.every((v) => edge.has(v))) faces.push(...face);
  }
  return faces;
}

function connect(faces: number[], from: number[], to: number[]) {
  from.forEach((a, i) => {
    const next = (i + 1) % from.length;
    const b = from[next] as number;
    const c = to[next] as number;
    const d = to[i] as number;
    faces.push(a, b, d, b, c, d);
  });
}

function close(faces: number[], rim: number[], center: number) {
  rim.forEach((a, i) => {
    faces.push(a, rim[(i + 1) % rim.length] as number, center);
  });
}

function wristPoint(p: Vector3, [z, width, height]: (typeof PROFILE)[number]) {
  const rise = 0.11 * (z - 0.55);
  const y = (p.y - 0.025) * height;
  return new Vector3(p.x * width, y + 0.025 + rise, z - 0.17 * y);
}

function wristBuffers(mesh: SkinnedMesh) {
  const geometry = mesh.geometry;
  const positions = Array.from(geometry.getAttribute("position").array);
  const joints = Array.from(geometry.getAttribute("skinIndex").array);
  const weights = Array.from(geometry.getAttribute("skinWeight").array);
  const inverse = mesh.matrixWorld.clone().invert();
  const wrist = mesh.skeleton.bones.findIndex((b) => b.name === "wrist");
  const append = (point: Vector3) => {
    joints.push(wrist, 0, 0, 0);
    weights.push(1, 0, 0, 0);
    return positions.push(...point.applyMatrix4(inverse).toArray()) / 3 - 1;
  };
  function apply(faces: number[]) {
    geometry.setIndex(faces);
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(joints, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
    geometry.deleteAttribute("normal");
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  }
  return { append, apply };
}

export function extendWrist(mesh: SkinnedMesh) {
  if (mesh.geometry.hasAttribute("uv")) weldSkin(mesh);
  const { append, apply } = wristBuffers(mesh);
  const rim = rimOf(mesh);
  let previous = rim.map(({ i }) => i);
  const faces = openWrist(mesh, previous);
  for (const profile of PROFILE) {
    const next = rim.map(({ p }) => append(wristPoint(p, profile)));
    connect(faces, previous, next);
    previous = next;
  }
  close(faces, previous, append(new Vector3(0, 0.212, 2.25)));
  apply(faces);
}
