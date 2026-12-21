import type { StorageLike } from "./settings";

export const LIVE_OPTIONS_KEY = "klawe-melodie.liveOptions";

export const DEPTH_SOURCES = ["off", "local", "browser", "wasm"] as const;
export type DepthSource = (typeof DEPTH_SOURCES)[number];
export type BrowserSource = Extract<DepthSource, "browser" | "wasm">;

export interface LiveOptions {
  depthSource: DepthSource;
  pointCloud: boolean;
  rgbMesh: boolean;
  pointFilter: boolean;
  oneEuro: boolean;
  prediction: boolean;
}

export type LiveKey = keyof LiveOptions;
export type FlagKey = Exclude<LiveKey, "depthSource">;

export const FLAG_PARAMS: Readonly<Record<FlagKey, string>> = {
  pointCloud: "cloud",
  rgbMesh: "mesh",
  pointFilter: "filter",
  oneEuro: "oneEuro",
  prediction: "predict",
};

export const FLAG_KEYS = Object.keys(FLAG_PARAMS) as FlagKey[];

export function liveDefaults(fast: boolean): LiveOptions {
  return {
    depthSource: "off",
    pointCloud: true,
    rgbMesh: false,
    pointFilter: true,
    oneEuro: fast,
    prediction: true,
  };
}

function parseSource(text: unknown): DepthSource | undefined {
  return DEPTH_SOURCES.find((source) => source === text);
}

const flags = new Map<unknown, boolean>([
  ["1", true],
  [true, true],
  ["0", false],
  [false, false],
]);

function parseFlag(text: unknown): boolean | undefined {
  return flags.get(text);
}

function recordOf(text: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null ? { ...value } : {};
  } catch {
    return {};
  }
}

function pickSource(query: URLSearchParams, stored: Record<string, unknown>) {
  return parseSource(query.get("depth")) ?? parseSource(stored["depthSource"]);
}

function pickFlag(
  query: URLSearchParams,
  stored: Record<string, unknown>,
  key: FlagKey,
) {
  return parseFlag(query.get(FLAG_PARAMS[key])) ?? parseFlag(stored[key]);
}

export function resolveLiveOptions(
  query: URLSearchParams,
  storage: StorageLike,
  fast: boolean,
): LiveOptions {
  const stored = recordOf(storage.getItem(LIVE_OPTIONS_KEY));
  const base = liveDefaults(fast);
  const next = { ...base };
  for (const key of FLAG_KEYS)
    next[key] = pickFlag(query, stored, key) ?? base[key];
  next.depthSource = pickSource(query, stored) ?? base.depthSource;
  return next;
}

export function writeQuery(query: URLSearchParams, options: LiveOptions) {
  const next = new URLSearchParams(query);
  next.set("depth", options.depthSource);
  for (const key of FLAG_KEYS)
    next.set(FLAG_PARAMS[key], options[key] ? "1" : "0");
  return next;
}

export function liveOptionsStore(
  initial: LiveOptions,
  storage: StorageLike,
  replace: (options: LiveOptions) => void,
) {
  let current = initial;
  const listeners = new Set<(options: LiveOptions) => void>();
  return {
    get: () => current,
    set(patch: Partial<LiveOptions>) {
      current = { ...current, ...patch };
      storage.setItem(LIVE_OPTIONS_KEY, JSON.stringify(current));
      replace(current);
      for (const listener of [...listeners]) listener(current);
    },
    toggle(key: FlagKey) {
      this.set(Object.assign({}, current, { [key]: !current[key] }));
    },
    subscribe(listener: (options: LiveOptions) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type LiveOptionsStore = ReturnType<typeof liveOptionsStore>;
