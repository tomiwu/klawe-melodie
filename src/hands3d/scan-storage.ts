import { finite, isRecord } from "../camera/vision-parse.ts";
import type { Proportions } from "./scan";

export type ScanStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type SavedPlayer = {
  profiles: Record<string, Proportions>;
  color?: number;
};
export type SavedScan = Record<string, SavedPlayer>;

export const scanKey = "klawe.handScan.v1";

export function browserStorage(): ScanStorage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function numbers(value: unknown, count: number) {
  if (!Array.isArray(value) || value.length !== count) return;
  const items: unknown[] = value;
  const parsed = items.map(finite);
  return parsed.every((v) => v !== undefined && v > 0) ? parsed : undefined;
}

function proportionsOf(value: unknown): Proportions | undefined {
  if (!isRecord(value)) return;
  const fingers = numbers(value["fingersMm"], 5);
  const widthMm = finite(value["widthMm"]);
  const lengthMm = finite(value["lengthMm"]);
  if (!fingers || !widthMm || !lengthMm) return;
  const [a, b, c, d, e] = fingers as [number, number, number, number, number];
  return { widthMm, lengthMm, fingersMm: [a, b, c, d, e] };
}

function profilesOf(value: unknown) {
  const profiles: Record<string, Proportions> = {};
  if (!isRecord(value)) return profiles;
  for (const [id, entry] of Object.entries(value)) {
    const parsed = proportionsOf(entry);
    if (parsed) profiles[id] = parsed;
  }
  return profiles;
}

function playerOf(value: unknown): SavedPlayer | undefined {
  if (!isRecord(value)) return;
  const profiles = profilesOf(value["profiles"]);
  if (!Object.keys(profiles).length) return;
  const color = finite(value["color"]);
  return color === undefined ? { profiles } : { profiles, color };
}

function savedFrom(data: unknown) {
  const saved: SavedScan = {};
  if (!isRecord(data)) return saved;
  for (const [id, entry] of Object.entries(data)) {
    const player = playerOf(entry);
    if (player) saved[id] = player;
  }
  return saved;
}

export function parseScan(text: string | null): SavedScan {
  if (!text) return {};
  try {
    return savedFrom(JSON.parse(text));
  } catch {
    return {};
  }
}

export function loadScan(storage?: ScanStorage): SavedScan {
  try {
    return parseScan(storage?.getItem(scanKey) ?? null);
  } catch {
    return {};
  }
}

export function saveScan(storage: ScanStorage | undefined, saved: SavedScan) {
  try {
    storage?.setItem(scanKey, JSON.stringify(saved));
  } catch {
    return;
  }
}

export function clearScan(storage?: ScanStorage) {
  try {
    storage?.removeItem(scanKey);
  } catch {
    return;
  }
}
