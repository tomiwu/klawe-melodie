import { pl } from "../i18n/pl";
import { listCameras } from "./secondary";

export function cameraOptions(
  cameras: { deviceId: string; label: string }[],
  chosen: string,
) {
  const named = cameras.map((c, i) => ({
    value: c.deviceId,
    text: c.label || pl.tracking.secondCameraName(i + 1),
  }));
  const kept = named.some((o) => o.value === chosen) ? chosen : "";
  return {
    options: [{ value: "", text: pl.tracking.noSecondCamera }, ...named],
    selected: kept,
  };
}

function option({ value, text }: { value: string; text: string }) {
  const el = document.createElement("option");
  el.textContent = text;
  el.value = value;
  return el;
}

export function secondaryPanel(
  section: HTMLElement,
  primaryId: () => string | undefined,
) {
  const select = document.createElement("select");
  select.setAttribute("aria-label", pl.tracking.secondCamera);
  select.dataset["id"] = "secondary-camera";
  function show(cameras: MediaDeviceInfo[]) {
    const next = cameraOptions(cameras, select.value);
    select.replaceChildren(...next.options.map(option));
    select.value = next.selected;
  }
  async function refresh() {
    show(await listCameras(primaryId()));
  }
  show([]);
  select.addEventListener("focus", () => void refresh());
  const media = navigator.mediaDevices as MediaDevices | undefined;
  media?.addEventListener("devicechange", () => void refresh());
  section.append(select);
  void refresh();
  return {
    refresh,
    choice: () => ({
      id: select.value,
      label: select.selectedOptions[0]?.textContent ?? "",
    }),
  };
}
