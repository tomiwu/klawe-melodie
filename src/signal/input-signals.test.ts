import { expect, it, vi } from "vitest";
import { pl } from "../i18n/pl";
import {
  BASELINE_SIGNALS,
  SIGNALS,
  SIGNAL_KEYS,
  defaultSignals,
  liveSignals,
  parseSignals,
  signalContext,
  signalController,
} from "./input-signals";

const query = (text: string) => new URLSearchParams(text);

it("disables raster cues and services even when debug flags request them", () => {
  const state = parseSignals(
    query("cloud=local&mirageModel=1&wilorModel=1&scorePrior=1"),
  ).signals;
  expect(liveSignals(state)).toEqual({
    ...BASELINE_SIGNALS,
    anatomicalSpan: true,
    bonePerspective: true,
    midiPhysics: true,
    scorePrior: true,
  });
});

it("lists the eleven signals in order with Polish labels", () => {
  expect(SIGNAL_KEYS).toEqual([
    "midiPhysics",
    "anatomicalSpan",
    "bonePerspective",
    "scorePrior",
    "depthModel",
    "handSilhouette",
    "fingertipShadow",
    "keyShading",
    "opticalFlow",
    "mirageModel",
    "wilorModel",
  ]);
  expect(SIGNALS.map((s) => s.step)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3]);
  expect(SIGNAL_KEYS.map((k) => pl.signals.items[k].label)).toEqual([
    "Fizyka MIDI",
    "Rozstaw dłoni",
    "Perspektywa kości",
    "Podpowiedź z nut",
    "Depth Anything",
    "Sylwetka dłoni",
    "Cień opuszka",
    "Ruch klawisza",
    "Przepływ optyczny",
    "Mirage (lokalny)",
    "WiLoR-mini (3D dłonie)",
  ]);
});

it("sets the documented defaults", () => {
  expect(defaultSignals({ cloud: null, depth: false })).toEqual({
    midiPhysics: true,
    anatomicalSpan: true,
    bonePerspective: true,
    scorePrior: false,
    depthModel: false,
    handSilhouette: true,
    fingertipShadow: true,
    keyShading: true,
    opticalFlow: true,
    mirageModel: false,
    wilorModel: false,
  });
  expect(Object.values(BASELINE_SIGNALS).some(Boolean)).toBe(false);
});

it.each([
  [{ cloud: "local", depth: false }, true],
  [{ cloud: "fixture", depth: false }, true],
  [{ cloud: null, depth: true }, true],
  [{ cloud: "other", depth: false }, false],
  [{ cloud: null, depth: false }, false],
])("turns the depth model on by default for %j: %s", (context, on) => {
  expect(defaultSignals(context).depthModel).toBe(on);
});

it("reads the context from the query", () => {
  expect(signalContext(query("cloud=local&depth=1"))).toEqual({
    cloud: "local",
    depth: true,
  });
  expect(signalContext(query(""))).toEqual({ cloud: null, depth: false });
});

it("parses individual flags", () => {
  const { signals, panel } = parseSignals(
    query("midiPhysics=0&scorePrior=1&depthModel=1&anatomicalSpan=x"),
  );
  expect(signals).toMatchObject({
    midiPhysics: false,
    scorePrior: true,
    depthModel: true,
    anatomicalSpan: true,
    bonePerspective: true,
  });
  expect(panel).toBe(false);
});

it("parses the signals list and lets a flag win over the list", () => {
  const { signals, panel } = parseSignals(
    query("signals=panel,-bonePerspective,+scorePrior,depthModel&scorePrior=0"),
  );
  expect(signals).toMatchObject({
    bonePerspective: false,
    scorePrior: false,
    depthModel: true,
    midiPhysics: true,
  });
  expect(panel).toBe(true);
});

it("parses the step two flags and list entries", () => {
  const { signals } = parseSignals(
    query(
      "handSilhouette=0&keyShading=1&signals=-opticalFlow,-fingertipShadow",
    ),
  );
  expect(signals).toMatchObject({
    handSilhouette: false,
    keyShading: true,
    opticalFlow: false,
    fingertipShadow: false,
  });
});

it("keeps the step three models off until asked", () => {
  const off = parseSignals(query("cloud=local&depth=1")).signals;
  expect(off).toMatchObject({ mirageModel: false, wilorModel: false });
  const on = parseSignals(query("mirageModel=1&signals=wilorModel")).signals;
  expect(on).toMatchObject({ mirageModel: true, wilorModel: true });
  const mixed = parseSignals(query("signals=+mirageModel,-wilorModel")).signals;
  expect(mixed).toMatchObject({ mirageModel: true, wilorModel: false });
});

it("gives every signal a Polish detail text", () => {
  for (const key of SIGNAL_KEYS)
    expect(pl.signals.items[key].detail.length).toBeGreaterThan(10);
});

it("opens the panel in debug mode and ignores empty list entries", () => {
  expect(parseSignals(query("debug=1&signals=,,")).panel).toBe(true);
  expect(parseSignals(query("")).panel).toBe(false);
});

it("toggles live and tells each listener about real changes only", () => {
  const controller = signalController(
    defaultSignals({ cloud: null, depth: false }),
  );
  const listener = vi.fn();
  const stop = controller.subscribe(listener);
  controller.set("midiPhysics", true);
  expect(listener).not.toHaveBeenCalled();
  controller.toggle("midiPhysics");
  expect(controller.isOn("midiPhysics")).toBe(false);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenLastCalledWith(
    expect.objectContaining({ midiPhysics: false, anatomicalSpan: true }),
  );
  controller.toggle("depthModel");
  expect(controller.state().depthModel).toBe(true);
  stop();
  controller.toggle("depthModel");
  expect(listener).toHaveBeenCalledTimes(2);
  expect(controller.isOn("depthModel")).toBe(false);
});
