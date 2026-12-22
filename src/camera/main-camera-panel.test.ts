import { afterEach, expect, it, vi } from "vitest";
import { mainCameraOptions, mainCameraPicker } from "./main-camera-panel";

afterEach(() => vi.unstubAllGlobals());

const list = [
  { kind: "videoinput", deviceId: "f", label: "FaceTime HD Camera" },
  { kind: "videoinput", deviceId: "u", label: "HD Pro Webcam C920" },
];

function element() {
  const listeners: Record<string, () => void> = {};
  return {
    listeners,
    value: "",
    textContent: "",
    title: "",
    className: "",
    hidden: false,
    disabled: false,
    dataset: {} as Record<string, string>,
    children: [] as { value: string; textContent: string }[],
    append: vi.fn(),
    setAttribute: vi.fn(),
    addEventListener: (name: string, run: () => void) => {
      listeners[name] = run;
    },
    replaceChildren(...items: { value: string; textContent: string }[]) {
      this.children = items;
    },
  };
}

function setup(saved: string | null, active?: string) {
  const select = element();
  const label = element();
  const media = element();
  const state = { devices: list, active };
  vi.stubGlobal("document", {
    createElement: (tag: string) =>
      tag === "select" ? select : tag === "label" ? label : element(),
  });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      addEventListener: media.addEventListener,
      enumerateDevices: () => Promise.resolve(state.devices),
    },
  });
  const storage = { getItem: vi.fn(() => saved), setItem: vi.fn() };
  const onPick = vi.fn();
  const onRefresh = vi.fn();
  const picker = mainCameraPicker({
    storage,
    active: () => state.active,
    onPick,
    onRefresh,
  });
  return { select, label, media, state, storage, onPick, onRefresh, picker };
}

it("shows a default entry only when no listed camera is selected", () => {
  expect(mainCameraOptions(list, "u").options.map((o) => o.value)).toEqual([
    "f",
    "u",
  ]);
  expect(mainCameraOptions(list, "gone")).toMatchObject({
    selected: "",
    options: [{ value: "", text: "Domyślna kamera" }, {}, {}],
  });
});

it("hides without cameras and shows the active or the planned camera", async () => {
  const t = setup(null);
  expect(t.label.hidden).toBe(true);
  await t.picker.refresh();
  expect(t.label.hidden).toBe(false);
  expect(t.select.value).toBe("u");
  expect(t.onRefresh).toHaveBeenCalledOnce();
  t.state.active = "f";
  await t.picker.refresh();
  expect(t.select.value).toBe("f");
  t.state.devices = [];
  t.media.listeners["devicechange"]?.();
  await vi.waitFor(() => {
    expect(t.label.hidden).toBe(true);
  });
});

it("saves a choice and ignores the default entry", async () => {
  const t = setup("f");
  await t.picker.refresh();
  t.select.value = "";
  t.select.listeners["change"]?.();
  expect(t.onPick).not.toHaveBeenCalled();
  t.select.value = "u";
  t.select.listeners["change"]?.();
  expect(t.storage.setItem).toHaveBeenCalledWith(expect.any(String), "u");
  expect(t.onPick).toHaveBeenCalledOnce();
});

it("locks the control and gives the reason", () => {
  const t = setup(null);
  t.picker.lock(true);
  expect(t.select.disabled).toBe(true);
  expect(t.label.title).toContain("Zatrzymaj nagrywanie");
  t.picker.lock(false);
  expect(t.select.disabled).toBe(false);
  expect(t.label.title).toBe("");
});

it("works when the browser has no media devices", () => {
  setup(null);
  vi.stubGlobal("navigator", {});
  const picker = mainCameraPicker({
    storage: { getItem: () => null, setItem: vi.fn() },
    active: () => undefined,
    onPick: vi.fn(),
    onRefresh: vi.fn(),
  });
  expect(picker.current()).toBeUndefined();
});
