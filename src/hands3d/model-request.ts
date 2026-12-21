import type { DepthPair } from "../camera/depth";
import { handKey } from "../camera/types";
import type { WilorHand, WilorResult } from "../camera/wilor-signal";
import { toWorld } from "../world/keys";
import { palmColor } from "../world/point-cloud";
import type { HandPatch } from "../world/refinement";
import type { Surface } from "./mano";

function valid(hand: WilorHand): hand is Surface {
  return (
    hand.confidence >= 0.5 &&
    hand.vertices?.length === 778 &&
    hand.faces?.length === 1538
  );
}

function matching(pair: DepthPair, mesh: Surface) {
  const matches = pair.aligned.hands.filter(
    (h) => h.side === mesh.side && h.cloudAnchored,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function modelRequest(
  pair: DepthPair,
  patches: HandPatch[],
  result: WilorResult,
) {
  const candidates = result.hands.filter(valid);
  const models = candidates.flatMap((mesh) => {
    if (candidates.some((m) => m !== mesh && m.side === mesh.side)) return [];
    const hand = matching(pair, mesh);
    if (!hand) return [];
    const key = handKey(hand);
    const points = patches.find((p) => p.key === key)?.positionsMm;
    if (!points?.length) return [];
    const source = pair.frame.hands.find((h) => handKey(h) === key);
    const rgb = palmColor(pair.raster, source?.image ?? []);
    return [{ key, mesh, rgb, target: hand.joints.map(toWorld), points }];
  });
  return { captureId: pair.captureId, models };
}

export type ModelRequest = ReturnType<typeof modelRequest>;
