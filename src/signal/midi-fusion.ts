import type { Joint } from "../camera/types";
import type { Decision, Id, Output } from "../tracking/session";
import { clampDt } from "./one-euro";

export const ATTACK_SECONDS = 0.035;
export const RELEASE_SECONDS = 0.09;

const FLOOR = 0.01;

export type Contact = { point: Joint; weight: number };
export type Fusion = { contact: (id: Id) => Contact | undefined };

type Target = { pitch: number; point: Joint };
type Envelope = Target & { weight: number };

export const keyOf = (id: Id) => `${id.side}${String(id.finger)}`;

export function mix(from: Joint, to: Joint, weight: number): Joint {
  return {
    x: from.x + (to.x - from.x) * weight,
    y: from.y + (to.y - from.y) * weight,
    z: from.z + (to.z - from.z) * weight,
  };
}

export function exact(held: readonly Decision[]) {
  const wanted = new Map<string, Target>();
  for (const { pitch, chosen, contact } of held)
    if (chosen && contact) wanted.set(keyOf(chosen), { pitch, point: contact });
  return wanted;
}

function ease(weight: number, goal: number, dt: number) {
  const tau = goal > weight ? ATTACK_SECONDS : RELEASE_SECONDS;
  return weight + (goal - weight) * (1 - Math.exp(-dt / tau));
}

export function midiFusion() {
  const envelopes = new Map<string, Envelope>();
  let clock = Number.NaN;
  function release(
    wanted: Map<string, Target>,
    held: readonly Decision[],
    dt: number,
  ) {
    for (const [key, envelope] of envelopes) {
      if (wanted.has(key)) continue;
      const weight = ease(envelope.weight, 0, dt);
      if (weight < FLOOR || held.some((d) => d.pitch === envelope.pitch))
        envelopes.delete(key);
      else envelope.weight = weight;
    }
  }
  function advance(held: readonly Decision[], dt: number) {
    const wanted = exact(held);
    release(wanted, held, dt);
    for (const [key, target] of wanted) {
      const weight = ease(envelopes.get(key)?.weight ?? 0, 1, dt);
      envelopes.set(key, { ...target, weight });
    }
  }
  function update(output: Output | undefined, nowMs: number): Fusion {
    const dt = clampDt((nowMs - clock) / 1000);
    clock = nowMs;
    advance(output?.held ?? [], dt);
    return { contact: (id) => contactOf(envelopes.get(keyOf(id))) };
  }
  return {
    update,
    reset() {
      envelopes.clear();
    },
  };
}

function contactOf(envelope: Envelope | undefined): Contact | undefined {
  return envelope && { point: envelope.point, weight: envelope.weight };
}
