import {
  BufferAttribute,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Vector3,
  type Bone,
  type SkinnedMesh,
} from "three";

const SIZE = 512;
const SPAN = 11;

function pigment(data: Uint8ClampedArray, start: number, x: number, z: number) {
  const mottling =
    Math.sin(13 * x + 3 * z + Math.cos(11 * z)) * Math.sin(15 * z - 7 * x);
  const grain = Math.abs((Math.sin(x * 1283 + z * 1932) * 43758.5) % 1) - 0.5;
  const vein = x + 0.23 + 0.11 * Math.sin(3 * z) + 0.05 * Math.sin(7 * z);
  const branch = vein - 0.44 * (z + 1.25) - 0.06 * Math.cos(z * 5);
  const vessel =
    Math.exp(-95 * vein * vein - 0.45 * (z + 0.7) ** 2) +
    0.65 * Math.exp(-140 * branch * branch - (z + 0.2) ** 2);
  const light = 229 + 5 * mottling + 19 * grain;
  data[start] = light - 30 * vessel;
  data[start + 1] = light + 2 * mottling - 4 * vessel;
  data[start + 2] = light + 6 * vessel;
  data[start + 3] = 255;
}

function folds(x: number, z: number, knuckle: boolean, phase: number) {
  const weight = Math.exp(-(knuckle ? 12 : 21) * x * x - 30 * z * z);
  const arc = z + 0.55 * x * x + 0.009 * Math.sin(26 * x + z * 13 + phase);
  const line = Math.max(0, Math.cos(66 * arc + Math.sin(11 * z) + phase)) ** 4;
  const crease = weight * (knuckle ? 19 * line - 7 : 3 + 47 * line);
  return [crease, crease + weight * 24, crease + weight * 22];
}

function shadeJoint(data: Uint8ClampedArray, bone: Bone, next: Bone) {
  const joint = bone.getWorldPosition(new Vector3());
  const axis = next
    .getWorldPosition(new Vector3())
    .sub(joint)
    .setY(0)
    .normalize();
  const knuckle = bone.name.endsWith("proximal");
  const cx = ((joint.x + SPAN / 2) * SIZE) / SPAN;
  const cy = ((joint.z + 7) * SIZE) / SPAN;
  for (let y = Math.floor(cy) - 25; y <= cy + 25; y++) {
    for (let x = Math.floor(cx) - 25; x <= cx + 25; x++) {
      const start = (y * SIZE + x) * 4;
      const dx = ((x - cx) * SPAN) / SIZE;
      const dz = ((y - cy) * SPAN) / SIZE;
      const dye = folds(
        dz * axis.x - dx * axis.z,
        -dx * axis.x - dz * axis.z,
        knuckle,
        joint.x * 5 + joint.z,
      );
      dye.forEach((value, i) => {
        data[start + i] = (data[start + i] as number) - value;
      });
    }
  }
}

function shadeJoints(data: Uint8ClampedArray, bones: Bone[], step: number) {
  bones.forEach((bone, i) => {
    const next = bones[i + step];
    if (next && bone.name.includes("phalanx")) shadeJoint(data, bone, next);
  });
}

export function pigmentMap(mesh: SkinnedMesh, points: Vector3[]) {
  const uv = new Float32Array(points.length * 2);
  points.forEach((p, i) => {
    uv[2 * i] = 0.5 + p.x / SPAN;
    uv[2 * i + 1] = (p.z + 7) / SPAN;
  });
  mesh.geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const { bones } = mesh.skeleton;
  const side = bones[0]?.name === "wrist" ? 1 : -1;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      pigment(
        data,
        (y * SIZE + x) * 4,
        (x / SIZE - 0.5) * SPAN * side,
        (y / SIZE) * SPAN - 7,
      );
    }
  }
  shadeJoints(data, bones, side);
  const map = new DataTexture(new Uint8Array(data.buffer), SIZE, SIZE);
  map.generateMipmaps = true;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}
