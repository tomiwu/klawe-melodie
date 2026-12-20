import type { Joint } from "../camera/types";
import type { Decision, Id, Output } from "../tracking/session";
import { attackFor, FIXED_ATTACK_SECONDS, heightPull } from "./midi-physics";
import { clampDt } from "./one-euro";

export const ATTACK_SECONDS = FIXED_ATTACK_SECONDS;
export const RELEASE_SECONDS = 0.09;

const FLOOR = 0.01;

export type Contact = { point: Joint; weight: number; height?: number };
export type Fusion = { contact: (id: Id) => Contact | undefined };

type Target = { pitch: number; point: Joint; velocity?: number };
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
  for (const { pitch, chosen, contact, velocity } of held)
    if (chosen && contact)
      wanted.set(keyOf(chosen), { pitch, point: contact, velocity });
  return wanted;
}

function ease(weight: number, goal: number, dt: number, attack: number) {
  const tau = goal > weight ? attack : RELEASE_SECONDS;
  return weight + (goal - weight) * (1 - Math.exp(-dt / tau));
}

export function midiFusion(physics: () => boolean = () => false) {
  const envelopes = new Map<string, Envelope>();
  let clock = Number.NaN;
  function release(
    wanted: Map<string, Target>,
    held: readonly Decision[],
    dt: number,
  ) {
    for (const [key, envelope] of envelopes) {
      if (wanted.has(key)) continue;
      const weight = ease(envelope.weight, 0, dt, ATTACK_SECONDS);
      if (weight < FLOOR || held.some((d) => d.pitch === envelope.pitch))
        envelopes.delete(key);
      else envelope.weight = weight;
    }
  }
  function advance(held: readonly Decision[], dt: number, on: boolean) {
    const wanted = exact(held);
    release(wanted, held, dt);
    for (const [key, target] of wanted) {
      const attack = attackFor(on, target.velocity);
      const weight = ease(envelopes.get(key)?.weight ?? 0, 1, dt, attack);
      envelopes.set(key, { ...target, weight });
    }
  }
  function update(output: Output | undefined, nowMs: number): Fusion {
    const dt = clampDt((nowMs - clock) / 1000);
    clock = nowMs;
    const on = physics();
    advance(output?.held ?? [], dt, on);
    return { contact: (id) => contactOf(envelopes.get(keyOf(id)), on) };
  }
  return {
    update,
    reset() {
      envelopes.clear();
    },
  };
}

function contactOf(
  envelope: Envelope | undefined,
  physics: boolean,
): Contact | undefined {
  if (!envelope) return undefined;
  const { point, weight } = envelope;
  return physics
    ? { point, weight, height: heightPull(weight) }
    : { point, weight };
}
