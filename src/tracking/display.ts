import type { Decision, Hand, Output } from "./session";
import type { Joint } from "../camera/types";

export type Controls = { threshold: number; latency: 0 | 1 | 2 };
export const defaults: Controls = { threshold: 0.35, latency: 0 };

export function confident(d: Decision, threshold: number): Decision {
  if (!d.chosen || (d.ranked[0]?.score ?? 0) >= threshold) return d;
  return { ...d, chosen: null, contact: null, reason: "confidence" };
}

function smooth(p: Joint, next?: Joint) {
  if (!next || Math.hypot(p.x - next.x, p.y - next.y, p.z - next.z) > 0.45)
    return p;
  return {
    x: 0.75 * p.x + 0.25 * next.x,
    y: 0.75 * p.y + 0.25 * next.y,
    z: 0.75 * p.z + 0.25 * next.z,
  };
}

function blend(hand: Hand, output: Output) {
  const next = output.hands.find((h) => h.side === hand.side);
  if (!next || next.state !== "tracked" || hand.state !== "tracked")
    return hand;
  return {
    ...hand,
    joints: hand.joints.map((p, i) => smooth(p, next.joints[i])),
    tips: hand.tips.map((t, i) => ({
      ...t,
      measured: smooth(t.measured, next.tips[i]?.measured),
    })),
  };
}

export function presentation() {
  const frames: Output[] = [];
  function push(output: Output, camera: boolean) {
    if (camera || !frames.length) frames.unshift(output);
    else frames[0] = output;
    if (frames.length > 3) frames.pop();
  }
  function read({ threshold, latency }: Controls) {
    const latest = frames[0];
    if (!latest) return;
    if (!latency && !latest.held.length && !latest.changes.length)
      return latest;
    const frame = frames[latency];
    const filter = (d: Decision) => confident(d, threshold);
    const hands = frames
      .slice(0, latency)
      .reduce(
        (hands, next) => hands.map((h) => blend(h, next)),
        frame?.hands ?? [],
      );
    return {
      ...(frame ?? latest),
      hands,
      changes: latest.changes.map(filter),
      held: latest.held.map(filter),
    };
  }
  return {
    push,
    read,
    latestTime: () => frames[0]?.t ?? 0,
    clear: () => {
      frames.length = 0;
    },
  };
}
