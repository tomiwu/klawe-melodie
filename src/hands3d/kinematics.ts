import { Quaternion, Vector3 } from "three";

export type Limit = readonly [number, number];
export type Pose = { positions: Vector3[]; rotations: Quaternion[] };

const DEG = Math.PI / 180;
const range = (lo: number, hi: number): Limit => [lo * DEG, hi * DEG];
export const LIMITS = {
  mcpFlexion: range(-22, 85),
  abduction: range(-13, 13),
  outerAbduction: range(-17, 17),
  pip: range(34, 105),
  dip: range(26, 80),
  thumbMcp: range(2, 68),
  thumbIp: range(8, 64),
  thumbCone: 22 * DEG,
  thumbDownBias: 0.35,
  dipCoupling: 0.78,
};

export function clamp(value: number, [lo, hi]: Limit) {
  return Math.min(hi, Math.max(lo, value || 0));
}

export type Link = { length: number; tilt: number };

function reach(links: Link[], angles: number[]) {
  let sum = 0;
  let x = 0;
  let y = 0;
  links.forEach(({ length, tilt }, i) => {
    sum += angles[i] as number;
    x += length * Math.cos(sum + tilt);
    y += length * Math.sin(sum + tilt);
  });
  return { x, y };
}

export function planar(
  links: Link[],
  curl: (s: number) => number[],
  goal: { x: number; y: number },
  base: Limit,
) {
  const distance = Math.hypot(goal.x, goal.y);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    const p = reach(links, [0, ...curl(mid)]);
    if (Math.hypot(p.x, p.y) > distance) lo = mid;
    else hi = mid;
  }
  const bent = curl((lo + hi) / 2);
  const p = reach(links, [0, ...bent]);
  const lead = Math.atan2(goal.y, goal.x) - Math.atan2(p.y, p.x);
  return [clamp(lead, base), ...bent];
}

function link(v: Vector3, along: Vector3, across: Vector3): Link {
  return { length: v.length(), tilt: Math.atan2(v.dot(across), v.dot(along)) };
}

function flat(v: Vector3, down: Vector3) {
  return v.clone().addScaledVector(down, -v.dot(down)).normalize();
}

function signed(a: Vector3, b: Vector3, axis: Vector3) {
  return Math.atan2(a.clone().cross(b).dot(axis), a.dot(b));
}

function assemble(rest: Vector3[], rotations: Quaternion[]): Pose {
  const positions = [(rest[0] as Vector3).clone()];
  for (let i = 1; i < rest.length; i++)
    positions.push(
      (rest[i] as Vector3)
        .clone()
        .sub(rest[i - 1] as Vector3)
        .applyQuaternion(rotations[i - 1] as Quaternion)
        .add(positions[i - 1] as Vector3),
    );
  return { positions, rotations };
}

const segment = (rest: Vector3[], i: number) =>
  (rest[i + 1] as Vector3).clone().sub(rest[i] as Vector3);

const fingerOnce =
  (spread: Limit) => (rest: Vector3[], target: Vector3, down: Vector3) => {
    const base = rest[1] as Vector3;
    const t = target.clone().sub(base);
    const u0 = flat((rest[4] as Vector3).clone().sub(base), down);
    const yaw = clamp(signed(u0, flat(t, down), down), spread);
    const turn = new Quaternion().setFromAxisAngle(down, yaw);
    const u = u0.clone().applyQuaternion(turn);
    const axis = u.clone().cross(down).normalize();
    const [a1, a2, a3] = planar(
      [1, 2, 3].map((i) => link(segment(rest, i), u0, down)),
      (s) => {
        const pip = LIMITS.pip[0] + s * (LIMITS.pip[1] - LIMITS.pip[0]);
        const dip = Math.max(
          LIMITS.dip[0],
          Math.min(LIMITS.dip[1], pip * LIMITS.dipCoupling),
        );
        return [pip, dip];
      },
      { x: t.dot(u), y: t.dot(down) },
      LIMITS.mcpFlexion,
    ) as [number, number, number];
    const hinge = (angle: number) =>
      new Quaternion().setFromAxisAngle(axis, angle).multiply(turn);
    const r1 = hinge(a1);
    const r2 = hinge(a1 + a2);
    const r3 = hinge(a1 + a2 + a3);
    return assemble(rest, [new Quaternion(), r1, r2, r3, r3]);
  };

function cone(from: Vector3, to: Vector3, limit: number) {
  const full = new Quaternion().setFromUnitVectors(from, to);
  return new Quaternion().slerp(
    full,
    Math.min(1, limit / full.angleTo(new Quaternion())),
  );
}

export type ThumbConfig = {
  coneRad: number;
  mcpMin: number;
  ipMin: number;
  ipMax: number;
  downBias: number;
  tuck: number;
  curlBias: number;
};

export const DEFAULT_THUMB: ThumbConfig = {
  coneRad: LIMITS.thumbCone,
  mcpMin: LIMITS.thumbMcp[0],
  ipMin: LIMITS.thumbIp[0],
  ipMax: LIMITS.thumbIp[1],
  downBias: LIMITS.thumbDownBias,
  tuck: 0,
  curlBias: 0,
};

function thumbSwing(rest: Vector3[], target: Vector3, config: ThumbConfig) {
  const root = rest[0] as Vector3;
  const first = segment(rest, 0).normalize();
  const tuck = Math.min(0.65, Math.max(0, config.tuck));
  const aim = target.clone().sub(root).normalize().lerp(first, tuck);
  return cone(first, aim.normalize(), config.coneRad);
}

function thumbOnce(
  rest: Vector3[],
  target: Vector3,
  down: Vector3,
  config: ThumbConfig,
) {
  const root = rest[0] as Vector3;
  const swing = thumbSwing(rest, target, config);
  const knuckle = segment(rest, 0).applyQuaternion(swing).add(root);
  const w = segment(rest, 1).applyQuaternion(swing).normalize();
  const t = target.clone().sub(knuckle);
  const side = flat(
    t.clone().addScaledVector(down, t.length() * config.downBias + 1e-4),
    w,
  );
  const axis = w.clone().cross(side).normalize();
  const span = config.ipMax - config.ipMin;
  const [a1, a2] = planar(
    [1, 2].map((i) => link(segment(rest, i).applyQuaternion(swing), w, side)),
    (s) => [
      Math.min(
        config.ipMax,
        Math.max(config.ipMin, config.ipMin + s * span + config.curlBias),
      ),
    ],
    { x: t.dot(w), y: t.dot(side) },
    [config.mcpMin, LIMITS.thumbMcp[1]],
  ) as [number, number];
  const hinge = (angle: number) =>
    new Quaternion().setFromAxisAngle(axis, angle).multiply(swing);
  const r2 = hinge(a1 + a2);
  return assemble(rest, [swing, hinge(a1), r2, r2]);
}

type Solver = (rest: Vector3[], goal: Vector3, down: Vector3) => Pose;

function refine(solve: Solver) {
  return (rest: Vector3[], target: Vector3, down: Vector3) => {
    const goal = target.clone();
    const miss = (pose: Pose) =>
      target.clone().sub(pose.positions.at(-1) as Vector3);
    let pose = solve(rest, goal, down);
    let best = pose;
    for (let i = 0; i < 6; i++) {
      goal.add(miss(pose));
      pose = solve(rest, goal, down);
      if (miss(pose).length() < miss(best).length()) best = pose;
    }
    return best;
  };
}

export const finger = refine(fingerOnce(LIMITS.abduction));
export const outerFinger = refine(fingerOnce(LIMITS.outerAbduction));
export function thumb(
  rest: Vector3[],
  target: Vector3,
  down: Vector3,
  config: ThumbConfig = DEFAULT_THUMB,
) {
  return refine((r, g, d) => thumbOnce(r, g, d, config))(rest, target, down);
}
