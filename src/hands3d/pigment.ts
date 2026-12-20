import {
  BufferAttribute,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  Vector3,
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
  const wrist = Math.exp(-0.6 * z * z);
  const light = 216 + 7 * mottling + 32 * grain - 48 * wrist * x * x;
  data[start] = light - 51 * vessel;
  data[start + 1] = light + 3 * mottling;
  data[start + 2] = light + 9 * vessel;
  data[start + 3] = 255;
}

function folds(x: number, z: number, knuckle: boolean, phase: number) {
  const weight = Math.exp(-18 * x * x - 25 * z * z);
  const arc = z + 0.43 * x * x + 0.012 * Math.sin(26 * x + z * 13 + phase);
  const line = Math.max(0, Math.cos(68 * arc + Math.sin(11 * z) + phase)) ** 4;
  const crease = weight * (knuckle ? 24 * line - 12 : 4 + 62 * line);
  return [crease, crease + weight * 34, crease + weight * 30];
}

function shadeJoint(data: Uint8ClampedArray, joint: Vector3, knuckle: boolean) {
  const cx = ((joint.x + SPAN / 2) * SIZE) / SPAN;
  const cy = ((joint.z + 7) * SIZE) / SPAN;
  for (let y = Math.floor(cy) - 23; y <= cy + 23; y++) {
    for (let x = Math.floor(cx) - 23; x <= cx + 23; x++) {
      const start = (y * SIZE + x) * 4;
      const dye = folds(
        ((x - cx) * SPAN) / SIZE,
        ((y - cy) * SPAN) / SIZE,
        knuckle,
        joint.x * 5 + joint.z,
      );
      dye.forEach((value, i) => {
        data[start + i] = (data[start + i] as number) - value;
      });
    }
  }
}

export function pigmentMap(mesh: SkinnedMesh, points: Vector3[]) {
  const uv = new Float32Array(points.length * 2);
  points.forEach((p, i) => {
    uv[2 * i] = 0.5 + p.x / SPAN;
    uv[2 * i + 1] = (p.z + 7) / SPAN;
  });
  mesh.geometry.setAttribute("uv1", new BufferAttribute(uv, 2));
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      pigment(
        data,
        (y * SIZE + x) * 4,
        (x / SIZE - 0.5) * SPAN,
        (y / SIZE) * SPAN - 7,
      );
    }
  }
  for (const bone of mesh.skeleton.bones) {
    if (bone.name.includes("phalanx"))
      shadeJoint(
        data,
        bone.getWorldPosition(new Vector3()),
        bone.name.endsWith("proximal"),
      );
  }
  const map = new DataTexture(new Uint8Array(data.buffer), SIZE, SIZE);
  map.channel = 1;
  map.generateMipmaps = true;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.needsUpdate = true;
  return map;
}
