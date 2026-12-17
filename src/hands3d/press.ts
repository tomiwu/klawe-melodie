import { keyX } from "../hand/layout";
import type { Expected, Found } from "../camera/judge";
import type { HandFrame, Side } from "../camera/types";
import { playingSide, type KeyboardMap } from "./retarget";
import { isBlackKey } from "../notes/colours";

export function nearest(frame: HandFrame | null, map: KeyboardMap, x: number) {
  const tips = frame?.hands
    .filter((h) => h.score >= 0.5)
    .flatMap((h) =>
      h.tips.map((p, i) => ({
        side: playingSide(h, map),
        finger: i + 1,
        distance: Math.abs(map.x(p) - x),
      })),
    );
  return tips?.sort((a, b) => a.distance - b.distance)[0];
}

function fallback(expected: Expected): Found {
  return { side: expected.hand ?? "R", finger: expected.finger };
}
export function selectFinger(
  pitch: number,
  expected: Expected | null,
  frame: HandFrame | null,
  map: KeyboardMap,
): Found | null {
  const x = keyX(pitch);
  if (x === null || !expected || isBlackKey(pitch)) return null;
  const tip = nearest(frame, map, x);
  return inReach(tip) ? tip : fallback(expected);
}

function inReach(
  tip: ReturnType<typeof nearest>,
): tip is NonNullable<typeof tip> {
  return !!tip && tip.distance <= 0.85;
}
export function presses() {
  const held = new Map<number, Found>();
  return {
    clear: () => {
      held.clear();
    },
    release: (pitch: number) => held.delete(pitch),
    press: (pitch: number, found: Found | null) => {
      held.delete(pitch);
      if (found) held.set(pitch, found);
    },
    current: (side: Side) => {
      const entry = [...held]
        .reverse()
        .find(([, found]) => found.side === side);
      return entry ? { finger: entry[1].finger, x: keyX(entry[0]) } : null;
    },
  };
}
