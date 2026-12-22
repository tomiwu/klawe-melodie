import { pl } from "../i18n/pl";
import { listCameras } from "./secondary";

export function namedCameras(cameras: { deviceId: string; label: string }[]) {
  return cameras.map((c, i) => ({
    value: c.deviceId,
    text: c.label || pl.tracking.secondCameraName(i + 1),
  }));
}

export function cameraOptions(
  cameras: { deviceId: string; label: string }[],
  chosen: string,
) {
  const named = namedCameras(cameras);
  const kept = named.some((o) => o.value === chosen) ? chosen : "";
  return {
    options: [{ value: "", text: pl.tracking.noSecondCamera }, ...named],
    selected: kept,
  };
}

export function optionElement({
  value,
  text,
}: {
  value: string;
  text: string;
}) {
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
    select.replaceChildren(...next.options.map(optionElement));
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
