import type { Range } from "../camera/types";
import { parseAddress } from "./address";
import { noteCommand } from "./note";
import { createSender, type Schedule } from "./sender";

export const REQUEST_TIMEOUT_MS = 2000;

export interface ResponseLike {
  ok: boolean;
  json: () => Promise<unknown>;
}

export interface RequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export type FetchLike = (
  url: string,
  init?: RequestInit,
) => Promise<ResponseLike>;

export type CheckResult = "ok" | "http" | "network";

export interface Tree {
  note: (pitch: number, velocity: number, range: Range) => void;
  check: () => Promise<CheckResult>;
  readEffect: () => Promise<string | null>;
  command: (body: string) => Promise<boolean>;
}

interface TreeDeps {
  fetch: FetchLike;
  schedule: Schedule;
  clock: { now: () => number };
  address: () => string;
  onFailure: () => void;
}

const EFFECT_NAME = /^[A-Za-z0-9_-]{1,32}$/;

function effectOf(state: unknown): string | null {
  if (typeof state !== "object" || state === null) return null;
  const effect = (state as Record<string, unknown>)["effect"];
  return typeof effect === "string" && EFFECT_NAME.test(effect) ? effect : null;
}

export function createTree(deps: TreeDeps): Tree {
  const sender = createSender(deps);

  const call = async (
    path: string,
    init: RequestInit = {},
  ): Promise<ResponseLike | null> => {
    const target = parseAddress(deps.address());
    if (!target.ok) return null;
    const controller = new AbortController();
    const cancel = deps.schedule(() => {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    try {
      const url = `${target.origin}${path}`;
      return await deps.fetch(url, { ...init, signal: controller.signal });
    } catch {
      return null;
    } finally {
      cancel();
    }
  };

  const post = async (body: string): Promise<boolean> => {
    const response = await call("/api/cmd", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body,
    });
    const answered = response?.ok === true;
    if (!answered) deps.onFailure();
    return answered;
  };

  const readState = async (): Promise<ResponseLike | null> => {
    const response = await call("/api/state");
    return response?.ok === true ? response : null;
  };

  const readEffect = async (): Promise<string | null> => {
    const response = await readState();
    if (response === null) deps.onFailure();
    return response === null ? null : effectOf(await response.json());
  };

  return {
    note: (pitch, velocity, range) => {
      void sender.submit(() => post(noteCommand(pitch, velocity, range)));
    },
    check: async () => {
      const response = await sender.submit(
        async () => call("/api/state"),
        true,
      );
      if (response === null) return "network";
      return response.ok ? "ok" : "http";
    },
    readEffect: async () =>
      (await sender.submit(async () => safely(readEffect), true)) ?? null,
    command: async (body) =>
      (await sender.submit(async () => post(body), true)) ?? false,
  };
}

async function safely<T>(run: () => Promise<T | null>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}
