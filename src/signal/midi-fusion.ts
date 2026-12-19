import type { Joint } from "../camera/types";
import { distance } from "../tracking/plane";
import type { Decision, Id, Output, Tip } from "../tracking/session";
import { keyContact } from "../world/keys";
import { clampDt } from "./one-euro";

export const ATTACK_SECONDS = 0.035;
export const RELEASE_SECONDS = 0.09;
export const REACH = 0.85;

const GROUNDABLE = ["ambiguous", "range", "busy", "missing", "stale"];
const FLOOR = 0.01;

export type Contact = { point: Joint; weight: number };
export type Fusion = { contact: (id: Id) => Contact | undefined };

type Envelope = { weight: number; point: Joint };

export const keyOf = (id: Id) => `${id.side}${String(id.finger)}`;

export function mix(from: Joint, to: Joint, weight: number): Joint {
  return {
    x: from.x + (to.x - from.x) * weight,
    y: from.y + (to.y - from.y) * weight,
    z: from.z + (to.z - from.z) * weight,
  };
}

export function exact(held: readonly Decision[]) {
  const wanted = new Map<string, Joint>();
  for (const { chosen, contact } of held)
    if (chosen && contact) wanted.set(keyOf(chosen), contact);
  return wanted;
}

export function nearest(pitch: number, tips: readonly Tip[]) {
  let best: { tip: Tip; point: Joint; gap: number } | undefined;
  for (const tip of tips) {
    const point = keyContact(pitch, tip.measured);
    const gap = distance(tip.measured, point);
    if (gap <= REACH && gap < (best?.gap ?? Infinity))
      best = { tip, point, gap };
  }
  return best;
}

function open(d: Decision) {
  return !d.chosen && GROUNDABLE.includes(d.reason);
}

export function grounded(output: Output) {
  const wanted = exact(output.held);
  const tips = output.hands.flatMap((h) => h.tips);
  for (const decision of output.held.filter(open)) {
    const match = nearest(
      decision.pitch,
      tips.filter((tip) => !wanted.has(keyOf(tip))),
    );
    if (match) wanted.set(keyOf(match.tip), match.point);
  }
  return wanted;
}

function ease(weight: number, goal: number, dt: number) {
  const tau = goal > weight ? ATTACK_SECONDS : RELEASE_SECONDS;
  return weight + (goal - weight) * (1 - Math.exp(-dt / tau));
}

export function midiFusion() {
  const envelopes = new Map<string, Envelope>();
  let clock = Number.NaN;
  function advance(wanted: Map<string, Joint>, dt: number) {
    for (const [key, point] of wanted)
      envelopes.set(key, { weight: envelopes.get(key)?.weight ?? 0, point });
    for (const [key, envelope] of envelopes) {
      const weight = ease(envelope.weight, wanted.has(key) ? 1 : 0, dt);
      if (weight < FLOOR && !wanted.has(key)) envelopes.delete(key);
      else envelope.weight = weight;
    }
  }
  function update(output: Output | undefined, nowMs: number): Fusion {
    const dt = clampDt((nowMs - clock) / 1000);
    clock = nowMs;
    advance(output ? grounded(output) : new Map<string, Joint>(), dt);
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
