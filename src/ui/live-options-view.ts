import type { DepthStatus } from "../camera/browser-depth-protocol";
import { pl } from "../i18n/pl";
import {
  DEPTH_SOURCES,
  FLAG_KEYS,
  type FlagKey,
  type LiveOptions,
} from "../live-options";

export function statusText(status: DepthStatus) {
  const text = pl.liveOptions.status;
  if (status.state === "loading") return text.loading;
  if (status.state === "failed") return text.failed;
  if (status.state === "idle") return "";
  return text.ready(
    pl.liveOptions.backends[status.backend],
    Math.round(status.ms),
  );
}

export interface ToggleView {
  key: FlagKey;
  label: string;
  on: boolean;
  state: string;
}

export function liveOptionsView(options: LiveOptions, status: DepthStatus) {
  const labels = pl.liveOptions;
  return {
    title: labels.title,
    source: {
      label: labels.depthSource,
      value: options.depthSource,
      choices: DEPTH_SOURCES.map((value) => ({
        value,
        label: labels.depthChoices[value],
      })),
    },
    toggles: FLAG_KEYS.map((key): ToggleView => ({
      key,
      label: labels[key],
      on: options[key],
      state: options[key] ? labels.on : labels.off,
    })),
    status: statusText(status),
  };
}
