import type { Joint, TrackedHand } from "../camera/types";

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

function middle(samples: Proportions[]) {
  const median = (read: (p: Proportions) => number) =>
    samples.map(read).sort((a, b) => a - b)[
      Math.floor(samples.length / 2)
    ] as number;
  const finger = (i: number) => median((p) => p.fingersMm[i] as number);
  const lengthMm = median((p) => p.lengthMm);
  return {
    widthMm: Math.max(
      0.6 * lengthMm,
      median((p) => p.widthMm),
    ),
    lengthMm,
    fingersMm: [finger(0), finger(1), finger(2), finger(3), finger(4)],
  } as const;
}

type Samples = { open: Proportions[]; other: Proportions[]; colors: number[] };

function average(colors: number[]) {
  const channel = (shift: number) =>
    Math.round(
      colors.reduce((sum, rgb) => sum + ((rgb >> shift) & 255), 0) /
        colors.length,
    );
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

function playerScan() {
  const samples = new Map<string, Samples>();
  const profiles = new Map<string, Proportions>();
  let tone: number | undefined;
  function forHand(id: string) {
    const data = samples.get(id) ?? { open: [], other: [], colors: [] };
    samples.set(id, data);
    return data;
  }
  function lock() {
    const tones: number[] = [];
    for (const [id, { open, other, colors }] of samples) {
      const best = open.length >= 6 ? open : [...open, ...other];
      if (best.length >= 6) profiles.set(id, middle(best));
      if (colors.length) tones.push(average(colors));
    }
    if (tones.length) tone = average(tones);
    samples.clear();
  }
  return { forHand, lock, profiles, color: () => tone };
}

export function handScan() {
  const players = new Map<string, ReturnType<typeof playerScan>>();
  let start: number | undefined;
  let done = false;
  function player(id = "") {
    const data = players.get(id) ?? playerScan();
    players.set(id, data);
    return data;
  }
  function lock() {
    if (done) return;
    done = true;
    for (const data of players.values()) data.lock();
  }
  function add(id: string, hand: TrackedHand, ms: number) {
    if (done || hand.score < 0.75) return;
    start ??= ms;
    if (ms - start >= 2200) {
      lock();
      return;
    }
    const data = player(hand.playerId).forHand(id);
    const points = hand.world ?? [];
    const open = proportions(points, 1000, true);
    if (open) data.open.push(open);
    else {
      const other = proportions(points, 1000);
      if (other) data.other.push(other);
    }
  }
  function tint(id: string, rgb: number, playerId?: string) {
    if (!done) player(playerId).forHand(id).colors.push(rgb);
  }
  function rescan() {
    start = undefined;
    done = false;
    players.clear();
  }
  function profile(id: string, playerId = "") {
    return players.get(playerId)?.profiles.get(id);
  }
  function estimate(id: string, playerId = "") {
    return (
      profile(id, playerId) ??
      players.get(playerId)?.profiles.values().next().value
    );
  }
  return {
    add,
    tint,
    lock,
    rescan,
    scanning: () => !done,
    profile,
    estimate,
    color: (playerId = "") => players.get(playerId)?.color(),
  };
}
