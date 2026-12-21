import { expect, it } from "vitest";
import {
  secondaryVideoName,
  sessionName,
  videoName,
  videoSeconds,
  videoType,
} from "./video";

it("pairs exports by local session date, including the first minute of a month", () => {
  const base = sessionName(new Date(2026, 0, 1, 0, 0, 9));
  expect(`${base}.json`).toBe("hand-session-20260101-000009.json");
  expect(videoName(base, "video/webm;codecs=vp9")).toBe(`${base}.webm`);
  expect(videoName(base, "video/mp4;codecs=avc1")).toBe(`${base}.mp4`);
  expect(secondaryVideoName(base, "video/webm")).toBe(`${base}-cam2.webm`);
  expect(secondaryVideoName(base, "video/mp4")).toBe(`${base}-cam2.mp4`);
});

it("chooses the preferred supported encoder or records only JSON", () => {
  expect(videoType(() => true)).toBe("video/webm;codecs=vp8");
  expect(videoType((m) => !m.includes("vp8"))).toBe("video/webm;codecs=vp9");
  expect(videoType((m) => m.endsWith("mp4"))).toBe("video/mp4");
  expect(videoType(() => false)).toBeUndefined();
});

it("aligns a late camera with the session clock without applying model offsets", () => {
  const sync = { sessionStartMs: 500.125, videoStartMs: 1750.625 };
  expect(videoSeconds(sync, 0)).toBe(-1.2505);
  expect(videoSeconds(sync, 1250.5)).toBe(0);
  expect(videoSeconds(sync, 2250.5)).toBe(1);
  expect(videoSeconds({}, 2000)).toBe(2);
});
