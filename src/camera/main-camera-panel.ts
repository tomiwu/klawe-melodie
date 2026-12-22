import { pl } from "../i18n/pl";
import { listCameras } from "../tracking/secondary";
import { namedCameras, optionElement } from "../tracking/secondary-panel";
import { chooseCamera, saveCamera, savedCamera } from "./main-camera";

interface PickerDeps {
  storage: Pick<Storage, "getItem" | "setItem">;
  active: () => string | undefined;
  onPick: () => void;
  onRefresh: () => void;
}

export function mainCameraOptions(
  cameras: { deviceId: string; label: string }[],
  current: string | undefined,
) {
  const named = namedCameras(cameras);
  const selected = named.find((o) => o.value === current)?.value ?? "";
  const placeholder = { value: "", text: pl.camera.defaultCamera };
  return { options: selected ? named : [placeholder, ...named], selected };
}

export function mainCameraPicker(deps: PickerDeps) {
  const select = document.createElement("select");
  select.dataset["testid"] = "main-camera-select";
  select.setAttribute("aria-label", pl.camera.picker);
  const element = document.createElement("label");
  element.className = "main-camera";
  element.append(pl.camera.picker, select);
  let cameras: MediaDeviceInfo[] = [];
  const current = () =>
    deps.active() ?? chooseCamera(cameras, savedCamera(deps.storage));
  function show() {
    const next = mainCameraOptions(cameras, current());
    select.replaceChildren(...next.options.map(optionElement));
    select.value = next.selected;
    element.hidden = !cameras.length;
  }
  async function refresh() {
    cameras = await listCameras();
    show();
    deps.onRefresh();
  }
  select.addEventListener("change", () => {
    if (!select.value) return;
    saveCamera(deps.storage, select.value);
    deps.onPick();
    void refresh();
  });
  const media = navigator.mediaDevices as MediaDevices | undefined;
  media?.addEventListener("devicechange", () => void refresh());
  show();
  return {
    element,
    refresh,
    current,
    lock(on: boolean) {
      select.disabled = on;
      element.title = on ? pl.camera.pickerLocked : "";
    },
  };
}
