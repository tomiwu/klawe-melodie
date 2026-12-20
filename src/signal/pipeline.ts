import type { Output } from "../tracking/session";
import { handFilter, type Filtered } from "./hand-filter";
import { midiFusion, type Depression, type Fusion } from "./midi-fusion";

export type Calm = Filtered & { fusion: Fusion };

export function handPipeline(
  physics: () => boolean = () => false,
  depression?: Depression,
) {
  const filter = handFilter();
  const fusion = midiFusion(physics, depression);
  return {
    update(output: Output | undefined, nowMs: number): Calm {
      const filtered = filter.update(output, nowMs);
      return { ...filtered, fusion: fusion.update(filtered.output, nowMs) };
    },
    reset() {
      filter.reset();
      fusion.reset();
    },
  };
}
