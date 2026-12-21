import {
  timeRequest,
  type Report,
  type RequestTime,
} from "../tracking/telemetry";
import { parseMirage, type MirageResult } from "./mirage-signal";
import { isRecord, unavailable } from "./vision-parse";
import { parseWilor, type WilorResult } from "./wilor-signal";

export type VisionModel = "mirage" | "wilor";
export type VisionStatus = "off" | "connecting" | "active" | "offline";
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

export const DEFAULT_VISION_URL = "http://127.0.0.1:8767";
const HOSTS = ["localhost", "127.0.0.1"];
const HEALTH_MS = 2000;
const COLD_MS = 20_000;
const WARM_MS = 10_000;
const RETRY_MS = 3000;
const GAP_MS = 120;
const FRESH_MS = 1500;

function parsed(given: string | null) {
  return given ? URL.parse(given) : null;
}

function allowed(url: URL | null): url is URL {
  if (!url || !["http:", "https:"].includes(url.protocol)) return false;
  return HOSTS.includes(url.hostname);
}

export function visionUrl(query: URLSearchParams) {
  const url = parsed(query.get("visionUrl"));
  return allowed(url) ? url.origin : DEFAULT_VISION_URL;
}

function requestInit(
  signal: AbortSignal,
  body: string | undefined,
): RequestInit {
  const common: RequestInit = {
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal,
  };
  if (body === undefined) return { ...common, method: "GET" };
  const headers = { "Content-Type": "application/json" };
  return { ...common, method: "POST", headers, body };
}

type Call = (
  path: string,
  signal: AbortSignal,
  body?: string,
) => Promise<unknown>;

function caller(origin: string, fetcher: Fetcher): Call {
  return async (path, signal, body) => {
    const response = await fetcher(origin + path, requestInit(signal, body));
    if (!response.ok) throw new Error("Local vision unavailable");
    const data: unknown = await response.json();
    signal.throwIfAborted();
    return data;
  };
}

function health(value: unknown, model: VisionModel) {
  if (!isRecord(value) || value["status"] !== "ok") return undefined;
  const entry = value[model];
  if (!isRecord(entry) || entry["available"] !== true) return undefined;
  return { warm: entry["ready"] === true };
}

function deadline(request: AbortController, ms: number) {
  return AbortSignal.any([request.signal, AbortSignal.timeout(ms)]);
}

function usableAge(age: number, shapeOnly = false) {
  if (!Number.isFinite(age) || age < 0) return false;
  return shapeOnly || age <= FRESH_MS;
}

interface Latest<T> {
  readonly value: T;
  readonly atMs: number;
}

interface Deps<T> {
  readonly model: VisionModel;
  readonly call: Call;
  readonly parse: (value: unknown) => T | undefined;
  readonly now: () => number;
  readonly notify: () => void;
  readonly report?: (time: RequestTime, value?: T) => void;
}

function channel<T>(deps: Deps<T>) {
  let status: VisionStatus = "off";
  let pending: AbortController | undefined;
  let checking: AbortController | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let retryAt = Infinity;
  let warm = false;
  let due = 0;
  let latest: Latest<T> | undefined;

  function set(next: VisionStatus) {
    if (status === next) return;
    status = next;
    deps.notify();
  }
  function cancelRetry() {
    clearTimeout(retry);
    retry = undefined;
    retryAt = Infinity;
  }
  function fail() {
    latest = undefined;
    retryAt = deps.now() + RETRY_MS;
    retry = setTimeout(() => void probe(), RETRY_MS);
    set("offline");
  }
  async function probe() {
    cancelRetry();
    const request = new AbortController();
    checking = request;
    const model = await deps
      .call("/health", deadline(request, HEALTH_MS))
      .then((value) => health(value, deps.model))
      .catch(() => undefined);
    if (request.signal.aborted) return;
    checking = undefined;
    if (!model) {
      fail();
      return;
    }
    warm = model.warm;
    set("active");
  }
  function clear() {
    pending?.abort();
    pending = undefined;
    due = 0;
    latest = undefined;
  }
  function deliver(result: Latest<T>, receive?: (value: T) => void) {
    const age = deps.now() - result.atMs;
    latest = undefined;
    if (!usableAge(age, !!receive)) return;
    if (receive) receive(result.value);
    else latest = result;
  }
  async function post(
    body: string,
    atMs: number,
    receive?: (value: T) => void,
  ) {
    const request = new AbortController();
    pending = request;
    const signal = deadline(request, warm ? WARM_MS : COLD_MS);
    const run = async () => {
      const raw = await deps.call(`/${deps.model}`, signal, body);
      return unavailable(raw) ? undefined : deps.parse(raw);
    };
    const value = await timeRequest<T | undefined>(
      deps.now,
      run,
      deps.report,
    ).catch(() => undefined);
    if (request.signal.aborted) return;
    pending = undefined;
    if (value === undefined) {
      fail();
      return;
    }
    warm = true;
    deliver({ value, atMs }, receive);
  }
  function ready(at: number) {
    if (at >= retryAt) void probe();
    return status === "active" && !pending && at >= due;
  }
  return {
    clear,
    status: () => status,
    setEnabled(on: boolean) {
      if (on === (status !== "off")) return;
      clear();
      checking?.abort();
      cancelRetry();
      if (on) {
        set("connecting");
        void probe();
      } else set("off");
    },
    submit(
      body: string | (() => string),
      capturedAtMs = deps.now(),
      receive?: (value: T) => void,
    ) {
      const at = deps.now();
      if (!ready(at)) return false;
      if (!usableAge(at - capturedAtMs, !!receive)) return false;
      due = at + GAP_MS;
      void post(
        typeof body === "string" ? body : body(),
        capturedAtMs,
        receive,
      );
      return true;
    },
    read(at: number, frameAt = at) {
      if (!latest || !usableAge(frameAt - latest.atMs)) return undefined;
      return usableAge(at - latest.atMs) ? latest.value : undefined;
    },
  };
}

export interface VisionOptions {
  readonly origin: string;
  readonly fetcher?: Fetcher;
  readonly now?: () => number;
  readonly report?: Report;
}

export function visionClient(options: VisionOptions) {
  const listeners = new Set<() => void>();
  const now = options.now ?? (() => performance.now());
  const call = caller(
    options.origin,
    options.fetcher ?? ((input, init) => fetch(input, init)),
  );
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const shared = { call, now, notify };
  return {
    mirage: channel<MirageResult>({
      ...shared,
      model: "mirage",
      parse: parseMirage,
    }),
    wilor: channel<WilorResult>({
      ...shared,
      model: "wilor",
      parse: parseWilor,
      report(time, value) {
        const hands = value?.hands ?? [];
        options.report?.({
          kind: "wilor",
          ...time,
          handsReturned: hands.length,
          hasMesh: hands.some((hand) => hand.vertices?.length === 778),
        });
      },
    }),
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type VisionClient = ReturnType<typeof visionClient>;
