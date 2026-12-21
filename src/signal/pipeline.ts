import type { Output } from "../tracking/session";
import { playingZone, type ZoneState } from "../world/playing-zone";
import { handFilter, type Filtered } from "./hand-filter";
import { midiFusion, type Depression, type Fusion } from "./midi-fusion";

export type Calm = Filtered & { fusion: Fusion };

export function handPipeline(
  physics: () => boolean = () => false,
  depression?: Depression,
) {
  const filter = handFilter(true);
  let zone: ZoneState = new Map();
  let last: Output | undefined;
  const fusion = midiFusion(physics, depression);
  return {
    update(output: Output | undefined, nowMs: number): Calm {
      zone = playingZone(zone, output?.hands ?? [], nowMs);
      const hands = Array.from(zone.values(), (entry) => entry.hand);
      last = output ?? (hands.length ? last : undefined);
      const filtered = filter.update(last && { ...last, hands }, nowMs);
      return { ...filtered, fusion: fusion.update(filtered.output, nowMs) };
    },
    reset() {
      filter.reset();
      zone.clear();
      last = undefined;
      fusion.reset();
    },
  };
}
