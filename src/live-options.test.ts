import { expect, it, vi } from "vitest";
import {
  LIVE_OPTIONS_KEY,
  liveDefaults,
  liveOptionsStore,
  resolveLiveOptions,
  writeQuery,
} from "./live-options";
import type { StorageLike } from "./settings";

function memory(initial?: string): StorageLike & { text: () => string | null } {
  let value: string | null = initial ?? null;
  return {
    getItem: () => value,
    setItem: (_key, next) => {
      value = next;
    },
    text: () => value,
  };
}

const none = () => new URLSearchParams();

it("defaults to One-Euro and prediction in fast mode with depth off", () => {
  expect(resolveLiveOptions(none(), memory(), true)).toEqual({
    depthSource: "off",
    pointCloud: true,
    rgbMesh: false,
    pointFilter: true,
    oneEuro: true,
    prediction: true,
  });
  expect(liveDefaults(false).oneEuro).toBe(false);
});

it("reads every setting from URL parameters first", () => {
  const query = new URLSearchParams(
    "depth=browser&cloud=0&mesh=1&filter=0&oneEuro=0&predict=0",
  );
  const stored = JSON.stringify({ depthSource: "local", cloud: true });
  expect(resolveLiveOptions(query, memory(stored), true)).toEqual({
    depthSource: "browser",
    pointCloud: false,
    rgbMesh: true,
    pointFilter: false,
    oneEuro: false,
    prediction: false,
  });
});

it("falls back to stored values and ignores invalid ones", () => {
  const stored = JSON.stringify({
    depthSource: "local",
    pointCloud: false,
    rgbMesh: false,
    pointFilter: false,
    oneEuro: "maybe",
    prediction: false,
  });
  const query = new URLSearchParams("depth=1&cloud=local&filter=2");
  expect(resolveLiveOptions(query, memory(stored), true)).toEqual({
    depthSource: "local",
    pointCloud: false,
    rgbMesh: false,
    pointFilter: false,
    oneEuro: true,
    prediction: false,
  });
});

it("accepts stored boolean values", () => {
  const stored = JSON.stringify({ pointCloud: true, oneEuro: false });
  expect(resolveLiveOptions(none(), memory(stored), false)).toMatchObject({
    pointCloud: true,
    rgbMesh: false,
    oneEuro: false,
  });
});

it("survives corrupt storage", () => {
  const defaults = liveDefaults(false);
  expect(resolveLiveOptions(none(), memory("{broken"), false)).toEqual(
    defaults,
  );
  expect(resolveLiveOptions(none(), memory("null"), false)).toEqual(defaults);
  expect(resolveLiveOptions(none(), memory("7"), false)).toEqual(defaults);
});

it("writes all six parameters and keeps unrelated ones", () => {
  const query = writeQuery(new URLSearchParams("latency=fast&depth=1"), {
    depthSource: "local",
    pointCloud: true,
    rgbMesh: true,
    pointFilter: false,
    oneEuro: true,
    prediction: false,
  });
  expect(query.toString()).toBe(
    "latency=fast&depth=local&cloud=1&mesh=1&filter=0&oneEuro=1&predict=0",
  );
});

it("persists changes, mirrors them to the URL and notifies listeners", () => {
  const storage = memory();
  const replace = vi.fn();
  const store = liveOptionsStore(liveDefaults(true), storage, replace);
  const listener = vi.fn();
  const off = store.subscribe(listener);
  store.set({ depthSource: "browser", oneEuro: false });
  expect(store.get()).toMatchObject({ depthSource: "browser", oneEuro: false });
  expect(JSON.parse(storage.text() ?? "")).toMatchObject({
    depthSource: "browser",
  });
  expect(replace).toHaveBeenCalledWith(store.get());
  expect(listener).toHaveBeenCalledWith(store.get());
  store.toggle("pointFilter");
  expect(store.get().pointFilter).toBe(false);
  store.toggle("pointFilter");
  expect(store.get().pointFilter).toBe(true);
  off();
  store.set({ prediction: false });
  expect(listener).toHaveBeenCalledTimes(3);
  expect(LIVE_OPTIONS_KEY).toContain("liveOptions");
});

it("accepts the WASM depth source from the URL", () => {
  const query = new URLSearchParams("depth=wasm");
  expect(resolveLiveOptions(query, memory(), false).depthSource).toBe("wasm");
});
