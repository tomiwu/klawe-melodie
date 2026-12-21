import { parseMirage, type MirageResult } from "./mirage-signal";
import { isRecord, unavailable } from "./vision-parse";
import { parseWilor, type WilorResult } from "./wilor-signal";

export type VisionModel = "mirage" | "wilor";
export type VisionStatus = "off" | "connecting" | "active" | "offline";
export type Fetcher = (input: string, init: RequestInit) => Promise<Response>;

export const DEFAULT_VISION_URL = "http://127.0.0.1:8767";
const HOSTS = ["localhost", "127.0.0.1"];
const TIMEOUT_MS = 1200;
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

function requestInit(body: string | undefined): RequestInit {
  const common: RequestInit = {
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (body === undefined) return { ...common, method: "GET" };
  const headers = { "Content-Type": "application/json" };
  return { ...common, method: "POST", headers, body };
}

type Call = (path: string, body?: string) => Promise<unknown>;

function caller(origin: string, fetcher: Fetcher): Call {
  return async (path, body) => {
    const response = await fetcher(origin + path, requestInit(body));
    if (!response.ok) throw new Error("Local vision unavailable");
    const data: unknown = await response.json();
    return data;
  };
}

function healthy(value: unknown, model: VisionModel) {
  if (!isRecord(value) || value["status"] !== "ok") return false;
  const entry = value[model];
  return isRecord(entry) && entry["available"] === true;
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
}

function channel<T>(deps: Deps<T>) {
  let status: VisionStatus = "off";
  let busy = false;
  let epoch = 0;
  let retryAt = 0;
  let due = 0;
  let latest: Latest<T> | undefined;
  function set(next: VisionStatus) {
    if (status === next) return;
    status = next;
    deps.notify();
  }
  function fail() {
    retryAt = deps.now() + RETRY_MS;
    set("offline");
  }
  function settle(mine: number, ok: boolean) {
    if (mine !== epoch) return;
    if (ok) set("active");
    else fail();
  }
  async function probe() {
    const mine = epoch;
    const ok = await deps
      .call("/health")
      .then((value) => healthy(value, deps.model))
      .catch(() => false);
    settle(mine, ok);
  }
  function keep(parsed: T | undefined) {
    latest =
      parsed === undefined ? undefined : { value: parsed, atMs: deps.now() };
  }
  function apply(reply: { value: unknown } | undefined) {
    keep(reply && deps.parse(reply.value));
    if (!reply || unavailable(reply.value)) fail();
    else set("active");
  }
  async function post(body: string) {
    const mine = epoch;
    busy = true;
    const reply = await deps
      .call(`/${deps.model}`, body)
      .then((value) => ({ value }))
      .catch(() => undefined);
    if (mine !== epoch) return;
    busy = false;
    apply(reply);
  }
  function ready(at: number) {
    return status === "active" && !busy && at >= due;
  }
  function retrying(at: number) {
    return status === "offline" && at >= retryAt;
  }
  return {
    status: () => status,
    setEnabled(on: boolean) {
      if (on === (status !== "off")) return;
      epoch += 1;
      busy = false;
      latest = undefined;
      if (on) {
        set("connecting");
        void probe();
      } else set("off");
    },
    submit(body: string) {
      const at = deps.now();
      if (ready(at)) {
        due = at + GAP_MS;
        void post(body);
      } else if (retrying(at)) {
        retryAt = at + RETRY_MS;
        void probe();
      }
    },
    read(at: number) {
      const fresh = latest && at - latest.atMs <= FRESH_MS;
      return status === "active" && fresh ? latest?.value : undefined;
    },
    clear() {
      latest = undefined;
    },
  };
}

export interface VisionOptions {
  readonly origin: string;
  readonly fetcher?: Fetcher;
  readonly now?: () => number;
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
