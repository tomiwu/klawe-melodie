import { afterEach, expect, it, vi } from "vitest";
import { cameraOptions, secondaryPanel } from "./secondary-panel";

function isElement(value: object): value is HTMLElement {
  return "append" in value;
}

afterEach(() => vi.unstubAllGlobals());

it("always offers none first and falls back to it for a missing choice", () => {
  const cameras = [
    { deviceId: "a", label: "Front" },
    { deviceId: "b", label: "" },
  ];
  expect(cameraOptions(cameras, "b")).toEqual({
    options: [
      { value: "", text: "Brak" },
      { value: "a", text: "Front" },
      { value: "b", text: "Kamera 2" },
    ],
    selected: "b",
  });
  expect(cameraOptions(cameras, "gone").selected).toBe("");
  expect(cameraOptions([], "").options).toHaveLength(1);
});

it("fills the selector from enumerated devices and reports the choice", async () => {
  const listeners: Record<string, () => void> = {};
  const select = {
    value: "",
    dataset: {} as Record<string, string>,
    children: [] as { value: string; textContent: string }[],
    attrs: {} as Record<string, string>,
    setAttribute(k: string, v: string) {
      this.attrs[k] = v;
    },
    addEventListener(name: string, cb: () => void) {
      listeners[name] = cb;
    },
    replaceChildren(...items: { value: string; textContent: string }[]) {
      this.children = items;
    },
    get selectedOptions() {
      return this.children.filter((c) => c.value === this.value);
    },
  };
  vi.stubGlobal("document", {
    createElement: (tag: string) =>
      tag === "select" ? select : { value: "", textContent: "" },
  });
  vi.stubGlobal("navigator", {
    mediaDevices: {
      addEventListener: (name: string, cb: () => void) => {
        listeners[`media-${name}`] = cb;
      },
      enumerateDevices: () =>
        Promise.resolve([
          { kind: "videoinput", deviceId: "p", label: "Primary" },
          { kind: "videoinput", deviceId: "s", label: "Second" },
        ]),
    },
  });
  const section = { append: vi.fn() };
  if (!isElement(section)) throw new Error("unreachable");
  const panel = secondaryPanel(section, () => "p");
  expect(select.children.map((c) => c.textContent)).toEqual(["Brak"]);
  await panel.refresh();
  expect(select.children.map((c) => c.value)).toEqual(["", "s"]);
  expect(panel.choice()).toEqual({ id: "", label: "Brak" });
  select.value = "s";
  expect(panel.choice()).toEqual({ id: "s", label: "Second" });
  expect(select.dataset["id"]).toBe("secondary-camera");
  expect(select.attrs["aria-label"]).toBe("Druga kamera");
  listeners["focus"]?.();
  listeners["media-devicechange"]?.();
  await panel.refresh();
  expect(select.value).toBe("s");
  select.children = [];
  expect(panel.choice().label).toBe("");
});
