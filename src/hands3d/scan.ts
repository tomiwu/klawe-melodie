import type { Joint, Side, TrackedHand } from "../camera/types";

export type Proportions = {
  readonly widthMm: number;
  readonly lengthMm: number;
  readonly fingersMm: readonly [number, number, number, number, number];
};

function within(value: number, low: number, high: number) {
  return value >= low && value <= high;
}

export function proportions(
  points: readonly Joint[],
  unitMm: number,
  requireOpen = false,
): Proportions | undefined {
  if (points.length !== 21) return;
  const mm = (a: number, b: number) => {
    const p = points[a] as Joint;
    const q = points[b] as Joint;
    return unitMm * Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
  };
  const length = (i: number) =>
    mm(i, i + 1) + mm(i + 1, i + 2) + mm(i + 2, i + 3);
  const widthMm = mm(5, 17);
  const lengthMm = mm(0, 9);
  const fingersMm = [
    length(1),
    length(5),
    length(9),
    length(13),
    length(17),
  ] as const;
  if (!within(widthMm, 25, 120)) return;
  if (!within(lengthMm, 35, 140)) return;
  const valid = fingersMm.every(
    (v, i) =>
      within(v, 20, 135) &&
      (!requireOpen || mm(4 * i + 1, 4 * i + 4) > 0.88 * v),
  );
  if (valid) return { widthMm, lengthMm, fingersMm };
}

function middle(samples: Proportions[], previous?: Proportions) {
  const median = (read: (p: Proportions) => number) => {
    const next = samples.map(read).sort((a, b) => a - b)[
      Math.floor(samples.length / 2)
    ] as number;
    return previous ? read(previous) * 0.75 + next * 0.25 : next;
  };
  const finger = (i: number) => median((p) => p.fingersMm[i] as number);
  return {
    widthMm: median((p) => p.widthMm),
    lengthMm: median((p) => p.lengthMm),
    fingersMm: [finger(0), finger(1), finger(2), finger(3), finger(4)],
  } as const;
}

export function liveSize() {
  const samples: Proportions[] = [];
  let profile: Proportions | undefined;
  let last: object | number | undefined;
  let calibrated = false;
  return (
    sample: Proportions | undefined,
    frame: object | number,
    cloud: boolean,
  ) => {
    if (!sample || frame === last || (calibrated && !cloud)) return profile;
    if (cloud && !calibrated) {
      samples.length = 0;
      profile = undefined;
      calibrated = true;
    }
    last = frame;
    samples.push(sample);
    if (samples.length > 7) samples.shift();
    profile = middle(samples, profile);
    return profile;
  };
}

export function handScan() {
  const samples: Record<Side, Proportions[]> = { L: [], R: [] };
  const fixed: Partial<Record<Side, Proportions>> = {};
  let start: number | undefined;
  let done = false;
  function lock() {
    if (done) return;
    done = true;
    for (const side of ["L", "R"] as const)
      if (samples[side].length >= 6) fixed[side] = middle(samples[side]);
  }
  function add(side: Side, hand: TrackedHand, ms: number) {
    if (done || hand.score < 0.75) return;
    start ??= ms;
    if (ms - start >= 2200) {
      lock();
      return;
    }
    const sample = proportions(hand.world ?? [], 1000, true);
    if (sample) samples[side].push(sample);
  }
  return {
    add,
    lock,
    scanning: () => !done,
    profile: (side: Side) => fixed[side],
  };
}
