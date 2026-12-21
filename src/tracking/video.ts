import type { Session } from "./session";

const formats = ["video/webm;codecs=vp8", "video/webm;codecs=vp9", "video/mp4"];

export function videoType(supported: (mime: string) => boolean) {
  return formats.find(supported);
}

export function sessionName(date: Date) {
  const digits = (n: number) => String(n).padStart(2, "0");
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()];
  const time = [date.getHours(), date.getMinutes(), date.getSeconds()];
  return `hand-session-${day.map(digits).join("")}-${time.map(digits).join("")}`;
}

export function videoName(base: string, mime: string) {
  return `${base}.${mime.startsWith("video/mp4") ? "mp4" : "webm"}`;
}

export function secondaryVideoName(base: string, mime: string) {
  return `${base}-cam2.${mime.startsWith("video/mp4") ? "mp4" : "webm"}`;
}

export function videoSeconds(
  {
    sessionStartMs,
    videoStartMs,
  }: Pick<Session, "sessionStartMs" | "videoStartMs">,
  elapsedMs: number,
) {
  const delay =
    sessionStartMs === undefined || videoStartMs === undefined
      ? 0
      : videoStartMs - sessionStartMs;
  return (elapsedMs - delay) / 1000;
}
