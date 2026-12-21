import {
  BufferAttribute,
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  RepeatWrapping,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Ray,
  SphereGeometry,
  Triangle,
  Vector3,
  type Object3D,
  type SkinnedMesh,
} from "three";
import { vertex } from "./contact";
import { pigmentMap } from "./pigment";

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
  texture.generateMipmaps = true;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.needsUpdate = true;
  return texture;
}
const detail = grain(128);

const skinMaterial = new MeshPhysicalMaterial({
  vertexColors: true,
  bumpMap: detail,
  bumpScale: 0.006,
  roughnessMap: detail,
  roughness: 0.91,
  envMapIntensity: 0.26,
  specularIntensity: 0.38,
  sheen: 0.08,
  sheenRoughness: 0.72,
  sheenColor: new Color(0xea8463),
  emissive: new Color(0x1c0d09),
});

const nailMaterial = new MeshPhysicalMaterial({
  vertexColors: true,
  roughness: 0.44,
  envMapIntensity: 0.18,
  clearcoat: 0.15,
  clearcoatRoughness: 0.38,
});

const bed = new Color(0xc0877f);
const cuticle = new Color(0x985e51);
const keratin = new Color(0xe9d3bc);

function nailColor({ x, y, z }: Vector3) {
  const edge = MathUtils.smoothstep(z + 0.17 * x * x, 0.76, 0.92);
  const crescent = MathUtils.smoothstep(-z - 0.48 * x * x, 0.54, 0.82);
  return bed
    .clone()
    .lerp(keratin, 0.34 * crescent)
    .lerp(cuticle, (1 - y) ** 1.7)
    .lerp(keratin, 0.84 * edge);
}

function nailPlate() {
  const geometry = new SphereGeometry(
    1,
    24,
    12,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2,
  );
  const position = geometry.getAttribute("position");
  const colors = new Float32Array(position.count * 3);
  const round = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i);
    nailColor(p).toArray(colors, i * 3);
    position.setXYZ(i, round(p.x) * (1 + p.z * 0.08), p.y, round(p.z));
  }
  geometry.setAttribute("color", new BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
const nailGeometry = nailPlate();

function nailBed(mesh: SkinnedMesh, shell: Mesh) {
  shell.updateMatrix();
  const inverse = shell.matrix.clone().invert();
  const count = mesh.geometry.getAttribute("position").count;
  const points = Array.from({ length: count }, (_, i) =>
    vertex(mesh, i).applyMatrix4(inverse),
  );
  const faces = mesh.geometry.index?.array ?? points.map((_, i) => i);
  const at = (i: number) => points[faces[i] as number] as Vector3;
  const triangles: Triangle[] = [];
  for (let i = 0; i < faces.length; i += 3) {
    const a = at(i);
    if (a.lengthSq() < 16)
      triangles.push(new Triangle(a, at(i + 1), at(i + 2)));
  }
  return triangles;
}

function seatNail(mesh: SkinnedMesh, shell: Mesh) {
  const triangles = nailBed(mesh, shell);
  const position = shell.geometry.getAttribute("position");
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  const hit = new Vector3();
  for (let i = 0; i < position.count; i++) {
    ray.origin.fromBufferAttribute(position, i).setY(2);
    let height = 0;
    for (const { a, b, c } of triangles) {
      if (ray.intersectTriangle(a, b, c, false, hit))
        height = Math.max(height, hit.y);
    }
    position.setY(i, height + 0.07 * position.getY(i) - 0.005);
  }
  shell.geometry.computeVertexNormals();
}

const NAMES = [
  "thumb",
  "index-finger",
  "middle-finger",
  "ring-finger",
  "pinky-finger",
];
const tones = {
  base: new Color(0xb98771),
  palm: new Color(0xd09782),
  tip: new Color(0xc4746c),
};

type Tint = (rgb: number | undefined) => void;
const videoTints = new WeakMap<Object3D, Tint>();

function registerTint(mesh: Mesh, strength: number) {
  const colors = mesh.geometry.getAttribute("color");
  const original = colors.clone();
  let last: number | undefined;
  videoTints.set(mesh, (rgb) => {
    if (rgb === last) return;
    last = rgb;
    const sampled = rgb === undefined ? tones.base : new Color(rgb);
    const color = tones.base.clone().lerp(sampled, strength);
    const red = color.r / tones.base.r;
    const green = color.g / tones.base.g;
    const blue = color.b / tones.base.b;
    for (let i = 0; i < colors.count; i++)
      colors.setXYZ(
        i,
        original.getX(i) * red,
        original.getY(i) * green,
        original.getZ(i) * blue,
      );
    colors.needsUpdate = true;
  });
}

export function setVideoSkinTint(root: Object3D, rgb: number | undefined) {
  root.traverse((node) => videoTints.get(node)?.(rgb));
}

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

function fingerTone(mesh: SkinnedMesh, i: number, color: Color) {
  const joints = mesh.geometry.getAttribute("skinIndex");
  const weights = mesh.geometry.getAttribute("skinWeight");
  let tip = 0;
  let fold = 0;
  for (let k = 0; k < 4; k++) {
    const name = mesh.skeleton.bones[joints.getComponent(i, k)]?.name ?? "";
    const weight = weights.getComponent(i, k);
    if (/-(distal|tip)$/.test(name)) tip += weight;
    if (name.includes("phalanx")) fold += weight * (1 - weight);
  }
  color.lerp(tones.tip, 0.58 * tip).multiplyScalar(1 - 0.14 * fold);
}

function edgeTone(color: Color, normal: Vector3) {
  const edge = 1 - normal.y ** 2;
  color.r *= 1 - 0.06 * edge;
  color.g *= 1 - 0.14 * edge;
  color.b *= 1 - 0.16 * edge;
}

export function tint(mesh: SkinnedMesh) {
  const count = mesh.geometry.getAttribute("position").count;
  const depth = concavity(mesh);
  const scale = Math.max(...depth, 1e-6);
  const points = Array.from({ length: count }, (_, i) => vertex(mesh, i));
  const material = skinMaterial.clone();
  material.map = pigmentMap(mesh, points);
  mesh.material = material;
  const colors = new Float32Array(count * 3);
  const color = new Color();
  const normals = mesh.geometry.getAttribute("normal");
  const normal = new Vector3();
  for (let i = 0; i < count; i++) {
    normal.fromBufferAttribute(normals, i).transformDirection(mesh.matrixWorld);
    const palm = MathUtils.smoothstep(-normal.y, 0, 1);
    color.copy(tones.base).lerp(tones.palm, palm);
    fingerTone(mesh, i, color);
    edgeTone(color, normal);
    const occlusion = Math.max(0, (depth[i] as number) / scale);
    color.multiplyScalar(1 - 0.26 * Math.min(1, occlusion * 2));
    color.toArray(colors, i * 3);
  }
  mesh.geometry.setAttribute("color", new BufferAttribute(colors, 3));
  registerTint(mesh, 0.89);
}

function prominence(p: Vector3, joint: Vector3, gap: number) {
  const x = (p.x - joint.x) / (gap * 0.47);
  const z = (p.z - joint.z) / (gap * 0.65);
  const dorsal = MathUtils.smoothstep(p.y - joint.y, 0, gap * 0.32);
  return dorsal * Math.max(0, 1 - x * x - z * z) ** 2;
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
    const lift = joints.reduce(
      (sum, k, j) =>
        sum + ([0.9, 1, 0.78, 0.64][j] as number) * prominence(p, k, gap),
      0,
    );
    if (lift === 0) continue;
    const n = new Vector3().fromBufferAttribute(normal, i);
    const amount = (Math.min(1, lift) * gap * 0.17) / scale;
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

function nailFrame(mesh: SkinnedMesh, distal: Object3D, tip: Object3D) {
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
  const thumb = distal.name.startsWith("thumb");
  const radial = thumb ? Math.sign(axis.x) * 0.58 : 0;
  const up = new Vector3(radial, 1, 0).projectOnPlane(axis).normalize();
  const side = up.clone().cross(axis);
  const top = Math.max(...close.map((p) => p.clone().sub(center).dot(up)));
  const width = Math.max(
    ...close.map((p) => Math.abs(p.clone().sub(center).dot(side))),
  );
  return { axis, length, center, thumb, side, up, top, width };
}

function nail(mesh: SkinnedMesh, distal: Object3D, tip: Object3D) {
  const frame = nailFrame(mesh, distal, tip);
  if (!frame) return undefined;
  const { axis, length, center, thumb, side, up, top, width } = frame;
  const shell = new Mesh(nailGeometry.clone(), nailMaterial);
  shell.position
    .copy(center)
    .addScaledVector(axis, length * (thumb ? 0.03 : 0.4));
  shell.quaternion.setFromRotationMatrix(
    new Matrix4().makeBasis(side, up, axis),
  );
  shell.scale.set(width * 0.64, top, length * (thumb ? 0.39 : 0.55));
  seatNail(mesh, shell);
  registerTint(shell, 0.34);
  shell.receiveShadow = true;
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
