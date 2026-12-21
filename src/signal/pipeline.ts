import type { Hand, Output } from "../tracking/session";
import {
  playingZone,
  zoneOpacity,
  type ZoneState,
} from "../world/playing-zone";
import { handFilter, type Filtered } from "./hand-filter";
import { midiFusion, type Depression, type Fusion } from "./midi-fusion";
import { poseEstimator, type EstimatorOptions } from "./pose-estimator";

export type Calm = Filtered & { fusion: Fusion; fade: (hand: Hand) => number };

export type LivePipeline = ReturnType<typeof livePipeline>;

export function livePipeline(options?: () => EstimatorOptions) {
  const estimator = poseEstimator(options);
  let timing: { rootSolveMs: number; ikMs: number } | undefined;
  return {
    measure(
      output: Output,
      stamp: number,
      rootSolveMs: number,
      arrivedMs = stamp,
    ) {
      const start = performance.now();
      estimator.measure(output, stamp, arrivedMs);
      timing = { rootSolveMs, ikMs: performance.now() - start };
    },
    display(output: Output | undefined, now: number) {
      const view = estimator.display(output, now);
      const result = { ...view, ...timing };
      timing = undefined;
      return result;
    },
    reset() {
      timing = undefined;
      estimator.reset();
    },
  };
}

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
