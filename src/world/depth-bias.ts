import { Vector3 } from "three";
import type { Joint } from "../camera/types";
import { pitchMm } from "./keys";

const frequency = 12;
const maxChangeMm = 12;
const maxBiasMm = 36;

export function depthBias(startMs: number) {
  const offset = new Vector3();
  const velocity = new Vector3();
  const target = new Vector3();
  const slope = new Vector3();
  let lastMs = startMs;

  function advance(nowMs: number) {
    const dt = (nowMs - lastMs) / 1000;
    if (dt <= 0) return;
    lastMs = nowMs;
    const decay = Math.exp(-frequency * dt);
    offset.sub(target);
    slope.copy(velocity).addScaledVector(offset, frequency);
    offset.addScaledVector(slope, dt).multiplyScalar(decay).add(target);
    velocity.addScaledVector(slope, -frequency * dt).multiplyScalar(decay);
  }

  function set(residual: Joint, nowMs: number) {
    advance(nowMs);
    target
      .copy(residual)
      .sub(offset)
      .clampLength(0, maxChangeMm / pitchMm)
      .add(offset)
      .clampLength(0, maxBiasMm / pitchMm);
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
