import type { Hand, Output } from "../tracking/session";
import {
  playingZone,
  zoneOpacity,
  type ZoneState,
} from "../world/playing-zone";
import { handFilter, type Filtered } from "./hand-filter";
import { midiFusion, type Depression, type Fusion } from "./midi-fusion";

export type Calm = Filtered & { fusion: Fusion; fade: (hand: Hand) => number };

export function handPipeline(
  physics: () => boolean = () => false,
  depression?: Depression,
  coast = false,
) {
  const filter = handFilter(true, coast);
  let zone: ZoneState = new Map();
  let last: Output | undefined;
  const fusion = midiFusion(physics, depression);
  return {
    update(output: Output | undefined, nowMs: number): Calm {
      zone = playingZone(zone, output?.hands ?? [], nowMs, coast);
      const hands = Array.from(zone.values(), (entry) => entry.hand);
      last = output ?? (hands.length ? last : undefined);
      const filtered = filter.update(last && { ...last, hands }, nowMs);
      const fade = (hand: Hand) => zoneOpacity(zone, hand, nowMs);
      return {
        ...filtered,
        fade,
        fusion: fusion.update(filtered.output, nowMs),
      };
    },
    reset() {
      filter.reset();
      zone.clear();
      last = undefined;
      fusion.reset();
    },
  };
}
