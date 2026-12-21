import { expect, it } from "vitest";
import { liveDefaults } from "../live-options";
import { liveOptionsView, statusText } from "./live-options-view";

it("labels the depth source choices and the five toggles in Polish", () => {
  const view = liveOptionsView(liveDefaults(true), { state: "idle" });
  expect(view.source.label).toBe("Źródło głębi");
  expect(view.source.value).toBe("off");
  expect(view.source.choices.map((c) => c.label)).toEqual([
    "Wył.",
    "Lokalny :8765",
    "Przeglądarka (WebGPU)",
    "Przeglądarka (WASM)",
  ]);
  expect(view.toggles.map((t) => [t.key, t.label, t.state])).toEqual([
    ["pointCloud", "Chmura RGB", "Wł."],
    ["rgbMesh", "Siatka RGB", "Wył."],
    ["pointFilter", "Filtr chmury", "Wł."],
    ["oneEuro", "Filtr One-Euro", "Wł."],
    ["prediction", "Predykcja 60 Hz", "Wł."],
  ]);
  expect(view.status).toBe("");
});

it("shows off state for disabled toggles", () => {
  const view = liveOptionsView(liveDefaults(false), { state: "idle" });
  expect(view.toggles.find((t) => t.key === "oneEuro")).toMatchObject({
    on: false,
    state: "Wył.",
  });
});

it("describes the depth worker state", () => {
  expect(statusText({ state: "loading" })).toBe("Ładowanie modelu głębi…");
  expect(statusText({ state: "failed" })).toBe("Głębia niedostępna");
  expect(statusText({ state: "ready", backend: "webgpu", ms: 41.6 })).toBe(
    "WebGPU · 42 ms",
  );
  expect(statusText({ state: "ready", backend: "wasm", ms: 300 })).toBe(
    "WASM · 300 ms",
  );
  expect(statusText({ state: "ready", backend: "local", ms: 20 })).toBe(
    "Lokalny · 20 ms",
  );
});
