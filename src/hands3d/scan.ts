import type { Joint, TrackedHand } from "../camera/types";
import {
  browserStorage,
  clearScan,
  loadScan,
  saveScan,
  type SavedScan,
  type ScanStorage,
} from "./scan-storage.ts";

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
  if (!within(widthMm, 15, 120)) return;
  if (!within(lengthMm, 25, 140)) return;
  const valid = fingersMm.every(
    (v, i) =>
      within(v, 12, 135) &&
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

const minSamples = 3;
const maxSamples = 120;
const scanMs = 2200;

type Samples = { open: Proportions[]; other: Proportions[]; colors: number[] };

function average(colors: number[]) {
  const channel = (shift: number) =>
    Math.round(
      colors.reduce((sum, rgb) => sum + ((rgb >> shift) & 255), 0) /
        colors.length,
    );
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

function keep<T>(list: T[], item: T) {
  list.push(item);
  if (list.length > maxSamples) list.shift();
}

function playerScan(initial?: SavedScan[string]) {
  const samples = new Map<string, Samples>();
  const profiles = new Map<string, Proportions>(
    Object.entries(initial?.profiles ?? {}),
  );
  let tone = initial?.color;
  function forHand(id: string) {
    const data = samples.get(id) ?? { open: [], other: [], colors: [] };
    samples.set(id, data);
    return data;
  }
  function lock() {
    const tones: number[] = [];
    for (const [id, { open, other, colors }] of samples) {
      const best = open.length >= minSamples ? open : [...open, ...other];
      if (best.length >= minSamples) profiles.set(id, middle(best));
      if (colors.length) tones.push(average(colors));
    }
    if (profiles.size && tones.length) tone = average(tones);
    if (profiles.size) samples.clear();
    return profiles.size > 0;
  }
  const saved = () => ({
    profiles: Object.fromEntries(profiles),
    ...(tone !== undefined && { color: tone }),
  });
  return { forHand, lock, profiles, saved, color: () => tone };
}

function restored(saved: SavedScan) {
  return new Map(
    Object.entries(saved).map(([id, entry]) => [id, playerScan(entry)]),
  );
}

export function handScan(storage: ScanStorage | undefined = browserStorage()) {
  const players = restored(loadScan(storage));
  let start: number | undefined;
  let done = players.size > 0;
  function player(id = "") {
    const data = players.get(id) ?? playerScan();
    players.set(id, data);
    return data;
  }
  function persist() {
    const saved: SavedScan = {};
    for (const [id, data] of players)
      if (data.profiles.size) saved[id] = data.saved();
    saveScan(storage, saved);
  }
  function lock() {
    if (done) return true;
    done = [...players.values()].map((data) => data.lock()).includes(true);
    if (done) persist();
    return done;
  }
  function collect(id: string, hand: TrackedHand) {
    const data = player(hand.playerId).forHand(id);
    const points = hand.world ?? [];
    const open = proportions(points, 1000, true);
    if (open) keep(data.open, open);
    else {
      const other = proportions(points, 1000);
      if (other) keep(data.other, other);
    }
  }
  function add(id: string, hand: TrackedHand, ms: number) {
    if (done || hand.score < 0.75) return;
    start ??= ms;
    if (ms - start < scanMs || !lock()) collect(id, hand);
  }
  function tint(id: string, rgb: number, playerId?: string) {
    if (!done) keep(player(playerId).forHand(id).colors, rgb);
  }
  function rescan() {
    start = undefined;
    done = false;
    players.clear();
    clearScan(storage);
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
