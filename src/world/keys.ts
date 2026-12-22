import type { Joint } from "../camera/types";

export const pitchMm = 22.8;
const depth = 136.8;
const blackDepth = 82;
const blackWidth = 13;
const gap = 1;
const count = 61;
const lowest = 36;
const centre = 4;
const front = 3;
const offsets = new Map([
  [1, -2],
  [3, 2],
  [6, -3],
  [8, 0],
  [10, 3],
]);
const whiteSteps = [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6];

export interface Key {
  readonly midi: number;
  readonly black: boolean;
  readonly x: number;
  readonly width: number;
  readonly depth: number;
  readonly down: number;
  readonly angle: number;
  readonly top: readonly Joint[];
}

export function toWorld(p: Joint): Joint {
  return {
    x: (p.x - centre) * pitchMm,
    y: p.y * pitchMm,
    z: (p.z - front) * pitchMm,
  };
}

export function toStage(p: Joint): Joint {
  return {
    x: p.x / pitchMm + centre,
    y: p.y / pitchMm,
    z: p.z / pitchMm + front,
  };
}

interface Patch {
  left: number;
  right: number;
  near: number;
  far: number;
}

function edge(midi: number): number {
  return (
    (Math.floor((midi - lowest) / 12) * 7 + (whiteSteps[midi % 12] ?? 0) - 18) *
    pitchMm
  );
}

function shoulder(midi: number, side: number, outer: number): number {
  const offset = offsets.get(midi % 12);
  if (offset === undefined || midi >= lowest + count) return outer;
  return edge(midi) + offset + side * (blackWidth / 2 + gap);
}

function outline(
  { left, right, near }: Patch,
  rear: Patch,
  y: number,
): Joint[] {
  const point = (x: number, z: number) => ({ x, y, z });
  const top = [point(left, near), point(right, near)];
  if (right !== rear.right)
    top.push(point(right, rear.near), point(rear.right, rear.near));
  top.push(point(rear.right, rear.far), point(rear.left, rear.far));
  if (left !== rear.left)
    top.push(point(rear.left, rear.near), point(left, rear.near));
  return top;
}

const natural = { width: pitchMm - gap, length: depth, height: 0, drop: 10 };
const accidental = {
  width: blackWidth,
  length: blackDepth,
  height: 11,
  drop: 7,
};

function patchesFor(
  midi: number,
  black: boolean,
  x: number,
  width: number,
  length: number,
) {
  const left = x - width / 2;
  const right = x + width / 2;
  const join = blackDepth + gap - depth;
  const face = {
    left,
    right,
    near: length - depth,
    far: black ? -depth : join,
  };
  const rear: Patch = black
    ? face
    : {
        left: shoulder(midi - 1, 1, left),
        right: shoulder(midi + 1, -1, right),
        far: -depth,
        near: join,
      };
  return { face, rear, patches: black ? [face] : [face, rear] };
}

function surface(midi: number) {
  const offset = offsets.get(midi % 12);
  const black = offset !== undefined;
  const x = edge(midi) + (offset ?? pitchMm / 2);
  const { width, length, height, drop } = black ? accidental : natural;
  const { face, rear, patches } = patchesFor(midi, black, x, width, length);
  const top = outline(face, rear, height);
  const rest: Key = {
    midi,
    black,
    x,
    width,
    depth: length,
    down: 0,
    angle: 0,
    top,
  };
  return { rest, patches, height, travel: Math.asin(drop / length) };
}

const surfaces = Array.from({ length: count }, (_, i) => surface(lowest + i));

function profile(midi: number) {
  const key = surfaces[midi - lowest];
  if (!key) throw new RangeError(`Invalid GO:KEYS pitch: ${String(midi)}`);
  return key;
}

function rotate(p: Joint, height: number, angle: number): Joint {
  const y = p.y - height;
  const z = p.z + depth;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: p.x, y: height + y * c - z * s, z: y * s + z * c - depth };
}

export function keyAt(midi: number, down = 0): Key {
  const { rest, height, travel } = profile(midi);
  const fraction = Math.max(0, Math.min(1, down));
  if (fraction === 0) return rest;
  const angle = travel * fraction;
  return {
    ...rest,
    down: fraction,
    angle,
    top: rest.top.map((p) => rotate(p, height, angle)),
  };
}

export function keyPatches(key: Key) {
  const { patches, height } = profile(key.midi);
  return patches.map((patch) => ({
    ...patch,
    point: (x: number, z: number) =>
      rotate({ x, y: height, z }, height, key.angle),
  }));
}

export function board(
  down: ReadonlyMap<number, number> = new Map(),
): readonly Key[] {
  return surfaces.map(({ rest }) => keyAt(rest.midi, down.get(rest.midi)));
}

export function keyContact(midi: number, p: Joint, down = 1): Joint {
  const { patches, height, travel } = profile(midi);
  const angle = travel * Math.max(0, Math.min(1, down));
  const local = rotate(toWorld(p), height, -angle);
  let best = Infinity;
  let point = local;
  for (const patch of patches) {
    const x = Math.max(patch.left, Math.min(local.x, patch.right));
    const z = Math.max(patch.far, Math.min(local.z, patch.near));
    const distance = (x - local.x) ** 2 + (z - local.z) ** 2;
    if (distance < best) {
      best = distance;
      point = { x, y: height, z };
    }
  }
  return toStage(rotate(point, height, angle));
}
