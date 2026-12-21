import type { Joint } from "../camera/types";
import { pitchMm } from "./keys";

const frequency = 12;
const maxChangeMm = 12;
const maxBiasMm = 36;

type Vec = { x: number; y: number; z: number };

function scaled(v: Vec, s: number): Vec {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

function sum(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function clamped(v: Vec, max: number): Vec {
  const length = Math.hypot(v.x, v.y, v.z);
  return length > max ? scaled(v, max / length) : v;
}

export function depthBias(startMs: number) {
  let offset: Vec = { x: 0, y: 0, z: 0 };
  let velocity: Vec = { x: 0, y: 0, z: 0 };
  let target: Vec = { x: 0, y: 0, z: 0 };
  let lastMs = startMs;

  function advance(nowMs: number) {
    const dt = (nowMs - lastMs) / 1000;
    if (dt <= 0) return;
    lastMs = nowMs;
    const decay = Math.exp(-frequency * dt);
    const away = sum(offset, scaled(target, -1));
    const slope = sum(velocity, scaled(away, frequency));
    offset = sum(scaled(sum(away, scaled(slope, dt)), decay), target);
    velocity = scaled(sum(velocity, scaled(slope, -frequency * dt)), decay);
  }

  function set(residual: Joint, nowMs: number) {
    advance(nowMs);
    const change = clamped(
      sum(residual, scaled(offset, -1)),
      maxChangeMm / pitchMm,
    );
    target = clamped(sum(change, offset), maxBiasMm / pitchMm);
  }

  function translate(joints: Joint[], nowMs: number) {
    advance(nowMs);
    return joints.map(({ x, y, z }) => ({
      x: x + offset.x,
      y: y + offset.y,
      z: z + offset.z,
    }));
  }
  return { set, translate };
}
