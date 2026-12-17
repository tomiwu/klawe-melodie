import type { Detection } from "../camera/detect";
import type { Calibration } from "../camera/mapping";
import type {
  HandFrame,
  Joint,
  Point,
  Side,
  TrackedHand,
} from "../camera/types";
import { keyCentre } from "../camera/mapping";

const clamp = (n: number, limit: number) =>
  Math.max(-limit, Math.min(limit, n));
function anchors(cal: Calibration | null) {
  const start = cal ? keyCentre(cal.low.pitch) - 35 : 0;
  const span = cal ? keyCentre(cal.high.pitch) - 35 - start : 0;
  const dx = cal ? cal.high.point.x - cal.low.point.x : 0;
  return { start, span, dx };
}
export function keyboardMap(cal: Calibration | null, d: Detection | null) {
  const { start, span, dx } = anchors(cal);
  const measured = dx / span;
  const spacing = d ? d.unit / 1.16 / d.width : 0;
  const error = Math.abs(Math.abs(dx) - spacing * span);
  const step = chooseStep(measured, spacing, error);
  const origin = cal ? cal.low.point.x - step * start : 0.5 - step * 7.5;
  const x = (p: Point) => 7.5 + clamp((p.x - origin) / step - 7.5, 7.5);
  const depth = (p: Point) =>
    d
      ? clamp((d.mid - p.y * d.height) / Math.max(1, d.bottom - d.top), 1)
      : clamp((0.77 - p.y) * 4, 1);
  return { x, depth, error, step };
}
function chooseStep(measured: number, spacing: number, error: number) {
  if (!Number.isFinite(measured) || Math.abs(measured) < 0.006)
    return spacing || 1 / 15;
  if (error > spacing * 1.25) return measured;
  return measured * 0.75 + Math.sign(measured) * spacing * 0.25;
}
export type KeyboardMap = ReturnType<typeof keyboardMap>;
export function playingSide(hand: TrackedHand, map: KeyboardMap): Side {
  const index = hand.image?.[5];
  const little = hand.image?.[17];
  if (!index || !little) return hand.side;
  const span = (little.x - index.x) / map.step;
  return Math.abs(span) < 0.35 ? hand.side : span > 0 ? "R" : "L";
}
const zero = { x: 0, y: 0, z: 0 };
function direction(a: Joint, b: Joint) {
  const x = b.x - a.x,
    y = b.y - a.y,
    z = b.z - a.z;
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}
export function solve(hand: TrackedHand, map: KeyboardMap) {
  const wrist = hand.image?.[0] ?? zero;
  const world = hand.world ?? [];
  const at = (i: number) => world[i] ?? zero;
  const index = direction(at(0), at(5)),
    pinky = direction(at(0), at(17));
  const yaw = clamp(
    Math.atan2(
      Math.sign(map.step) * (index.x + pinky.x),
      Math.abs(index.y + pinky.y),
    ),
    0.38,
  );
  const roll = clamp(
    (index.z - pinky.z) * (playingSide(hand, map) === "R" ? 1 : -1),
    0.24,
  );
  const bones = Array.from({ length: 15 }, (_, i) => {
    const j = 1 + i + Math.floor(i / 3);
    const v = direction(at(j), at(j + 1));
    return {
      x: Math.sign(map.step) * clamp(v.x, 0.35),
      y: clamp(-v.z, 0.7),
      z: -Math.abs(v.y),
    };
  });
  const center =
    hand.tips
      .slice(1, 4)
      .map(map.x)
      .sort((a, b) => a - b)[1] ?? map.x(wrist);
  return {
    x: center - 3.4 * Math.sin(yaw * 0.45),
    depth: map.depth(wrist),
    yaw,
    roll,
    bones,
  };
}

const blend = (a: number, b: number, t: number) => a + clamp((b - a) * t, 0.18);
export function follower(side: Side) {
  let x = side === "L" ? 4 : 11,
    depth = 0,
    yaw = 0,
    roll = 0,
    weight = 0;
  let target: ReturnType<typeof solve> | null = null;
  let seen = -Infinity,
    last = 0;
  const bones = Array.from({ length: 15 }, () => ({ ...zero, z: -1 }));
  return (frame: HandFrame | null, map: KeyboardMap, now: number) => {
    const hand = frame?.hands.find(
      (h) => h.score >= 0.5 && playingSide(h, map) === side,
    );
    const acquired = now - seen > 500;
    if (hand && frame) {
      seen = frame.atMs;
      target = solve(hand, map);
    }
    const tracked = now - seen <= 500;
    const t = 1 - Math.exp(-Math.max(0, now - last) / 85);
    last = now;
    const aim = tracked ? target : null;
    if (aim) {
      if (acquired) x = aim.x;
      else if (Math.abs(aim.x - x) > 0.045) x = blend(x, aim.x, t);
    }
    depth = blend(depth, aim?.depth ?? 0, t);
    yaw = blend(yaw, aim?.yaw ?? 0, t);
    roll = blend(roll, aim?.roll ?? 0, t);
    weight = blend(weight, tracked ? 1 : 0, t);
    aim?.bones.forEach((b, i) => {
      const a = bones[i];
      if (a)
        for (const axis of ["x", "y", "z"] as const)
          a[axis] = blend(a[axis], b[axis], t);
    });
    return {
      side,
      position: { x, y: 1.25, z: 4.72 + depth * 0.18 },
      yaw,
      roll,
      bones,
      weight,
      state: tracked ? "tracked" : "rest",
      finger: null as number | null,
      key: null as number | null,
      visible: tracked,
    };
  };
}
export type Pose = ReturnType<ReturnType<typeof follower>>;
