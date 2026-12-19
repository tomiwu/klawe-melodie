import type { Joint } from "../camera/types";

export type EuroParams = { minCutoff: number; beta: number; dCutoff: number };

export const EURO_DEFAULTS: EuroParams = {
  minCutoff: 1.2,
  beta: 0.35,
  dCutoff: 1,
};

const MIN_DT = 1 / 120;
const MAX_DT = 0.25;

export function clampDt(dt: number) {
  return Number.isFinite(dt) ? Math.min(MAX_DT, Math.max(MIN_DT, dt)) : MIN_DT;
}

export function smoothing(cutoff: number, dt: number) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export function oneEuro(params: Partial<EuroParams> = {}) {
  const { minCutoff, beta, dCutoff } = { ...EURO_DEFAULTS, ...params };
  let value: number | undefined;
  let rate = 0;
  return {
    next(sample: number, seconds: number) {
      if (value === undefined) {
        value = sample;
        return sample;
      }
      const dt = clampDt(seconds);
      rate += smoothing(dCutoff, dt) * ((sample - value) / dt - rate);
      const cutoff = minCutoff + beta * Math.abs(rate);
      value += smoothing(cutoff, dt) * (sample - value);
      return value;
    },
    reset() {
      value = undefined;
      rate = 0;
    },
  };
}

export function oneEuro3(params: Partial<EuroParams> = {}) {
  const axes = [oneEuro(params), oneEuro(params), oneEuro(params)] as const;
  return {
    next(p: Joint, seconds: number): Joint {
      return {
        x: axes[0].next(p.x, seconds),
        y: axes[1].next(p.y, seconds),
        z: axes[2].next(p.z, seconds),
      };
    },
    reset() {
      for (const axis of axes) axis.reset();
    },
  };
}
