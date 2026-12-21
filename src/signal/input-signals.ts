export type SignalContext = { cloud: string | null; depth: boolean };

type SignalDefinition = {
  readonly key: string;
  readonly step: 1 | 2 | 3;
  readonly on: (context: SignalContext) => boolean;
};

const depthAvailable = (context: SignalContext) =>
  context.cloud === "local" || context.cloud === "fixture" || context.depth;

export const SIGNALS = [
  { key: "midiPhysics", step: 1, on: () => true },
  { key: "anatomicalSpan", step: 1, on: () => true },
  { key: "bonePerspective", step: 1, on: () => true },
  { key: "scorePrior", step: 1, on: () => false },
  { key: "depthModel", step: 1, on: depthAvailable },
  { key: "handSilhouette", step: 2, on: () => true },
  { key: "fingertipShadow", step: 2, on: () => true },
  { key: "keyShading", step: 2, on: () => true },
  { key: "opticalFlow", step: 2, on: () => true },
  { key: "mirageModel", step: 3, on: () => false },
  { key: "wilorModel", step: 3, on: () => false },
] as const satisfies readonly SignalDefinition[];

export type SignalKey = (typeof SIGNALS)[number]["key"];
export type InputSignals = Readonly<Record<SignalKey, boolean>>;
export type SignalListener = (state: InputSignals) => void;

export const SIGNAL_KEYS: readonly SignalKey[] = SIGNALS.map((s) => s.key);

function build(read: (definition: SignalDefinition) => boolean): InputSignals {
  return Object.fromEntries(
    SIGNALS.map((s) => [s.key, read(s)]),
  ) as InputSignals;
}

export const BASELINE_SIGNALS: InputSignals = build(() => false);

export function liveSignals(state: InputSignals): InputSignals {
  return {
    ...BASELINE_SIGNALS,
    anatomicalSpan: state.anatomicalSpan,
    bonePerspective: state.bonePerspective,
    midiPhysics: state.midiPhysics,
    scorePrior: state.scorePrior,
  };
}

export function defaultSignals(context: SignalContext): InputSignals {
  return build((s) => s.on(context));
}

export function signalContext(query: URLSearchParams): SignalContext {
  return { cloud: query.get("cloud"), depth: query.get("depth") === "1" };
}

function flag(value: string | null) {
  if (value === "1") return true;
  if (value === "0") return false;
  return undefined;
}

function tokens(query: URLSearchParams) {
  return (query.get("signals") ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

function listed(list: readonly string[], key: string) {
  if (list.includes(key) || list.includes(`+${key}`)) return true;
  if (list.includes(`-${key}`)) return false;
  return undefined;
}

export function parseSignals(query: URLSearchParams) {
  const base = defaultSignals(signalContext(query));
  const list = tokens(query);
  const signals = build(
    (s) =>
      flag(query.get(s.key)) ?? listed(list, s.key) ?? base[s.key as SignalKey],
  );
  const panel = query.get("debug") === "1" || list.includes("panel");
  return { signals, panel };
}

export function signalController(initial: InputSignals) {
  let state = initial;
  const listeners = new Set<SignalListener>();
  function set(key: SignalKey, on: boolean) {
    if (state[key] === on) return;
    state = { ...state, [key]: on };
    for (const listener of [...listeners]) listener(state);
  }
  return {
    state: () => state,
    isOn: (key: SignalKey) => state[key],
    set,
    toggle: (key: SignalKey) => {
      set(key, !state[key]);
    },
    subscribe: (listener: SignalListener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type SignalController = ReturnType<typeof signalController>;
