import { pl } from "../i18n/pl";
import type { SyncSummary } from "./sync";

const verdicts = {
  ready: pl.tracking.sync.ready,
  needs_c4: pl.tracking.sync.needsC4,
  no_video: pl.tracking.sync.noVideo,
};

export function syncText(summary: SyncSummary) {
  return [
    pl.tracking.sync.strikes(summary.c4Strikes),
    pl.tracking.sync.fps(summary.cameraFps),
    pl.tracking.sync.offset(summary.videoDelayMs),
    verdicts[summary.status],
  ].join(" · ");
}
