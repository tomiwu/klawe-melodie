import type { Joint } from "../camera/types";
import type { Decision, Hand, Output } from "../tracking/session";
import { nominal, project, type Camera } from "./camera";
import { board, toWorld, type Key } from "./keys";

type Skeleton = {
  readonly raw: readonly Joint[];
  readonly fused: readonly Joint[];
  readonly tips: readonly Joint[];
};

export interface World {
  readonly camera: Camera;
  readonly keys: readonly Key[];
  readonly visibleKeys: readonly number[];
  readonly visibleKeyRange: readonly [number, number] | null;
  readonly hands: readonly Skeleton[];
  readonly contacts: readonly {
    readonly midi: number;
    readonly target: Joint | null;
    readonly reason?: string;
  }[];
}

export function inView(camera: Camera, key: Key) {
  const margin = camera.width * 0.005;
  return key.top.every((point) => {
    const { x, y, depth } = project(camera, point);
    return (
      depth > 0 &&
      x >= margin &&
      x <= camera.width - margin &&
      y >= margin &&
      y <= camera.height - margin
    );
  });
}

function skeleton(hand: Hand, held: Decision[]): Skeleton {
  const raw = hand.joints.map(toWorld);
  const fused = raw.slice();
  for (const { chosen, contact } of held) {
    if (chosen?.side === hand.side && contact && fused[4 * chosen.finger])
      fused[4 * chosen.finger] = toWorld(contact);
  }
  return { raw, fused, tips: hand.tips.map((t) => toWorld(t.measured)) };
}

function range(keys: number[]): World["visibleKeyRange"] {
  const low = keys.at(0),
    high = keys.at(-1);
  return low && high ? [low, high] : null;
}

export function snapshot(output?: Output): World {
  const camera = output?.camera ?? nominal();
  const held = output?.held ?? [];
  const keys = board(new Map(held.map((d) => [d.pitch, 1])));
  const visibleKeys = keys.filter((k) => inView(camera, k)).map((k) => k.midi);
  return {
    camera,
    keys,
    visibleKeys,
    visibleKeyRange: range(visibleKeys),
    hands: (output?.hands ?? []).map((h) => skeleton(h, held)),
    contacts: held.map((d) => ({
      midi: d.pitch,
      target:
        d.contact && visibleKeys.includes(d.pitch) ? toWorld(d.contact) : null,
      reason: d.reason,
    })),
  };
}
