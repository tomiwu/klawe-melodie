import { expect, it, vi } from "vitest";
import type { Hand } from "./session";
import { renderVisibility, timeRequest } from "./telemetry";

it("distinguishes zone exit, stale samples, depth loss and the visible fallback", () => {
  const hand: Hand = {
    side: "L",
    state: "tracked",
    scale: 1,
    tips: [],
    joints: Array.from({ length: 21 }, () => ({ x: 4, y: 1, z: 2 })),
  };
  const visible = [{ visible: true }];
  expect(renderVisibility(visible, [hand], true, false)).toEqual({
    trackedInZone: true,
    visibilityReason: "visible",
  });
  expect(renderVisibility(visible, [hand], false).visibilityReason).toBe(
    "hidden",
  );
  expect(renderVisibility([]).visibilityReason).toBe("no-hands");
  expect(
    renderVisibility([], [{ ...hand, state: "lost" }]).visibilityReason,
  ).toBe("stale");
  expect(renderVisibility([], [{ ...hand, joints: [] }]).visibilityReason).toBe(
    "incomplete",
  );
  expect(
    renderVisibility([], [{ ...hand, joints: [] }], true, false)
      .visibilityReason,
  ).toBe("no-depth");
  expect(renderVisibility([], [hand], true, false).visibilityReason).toBe(
    "no-depth",
  );
  expect(renderVisibility([], [hand]).visibilityReason).toBe("hidden");
  const outside = hand.joints.map((p) => ({ ...p, y: 30 }));
  expect(renderVisibility([], [{ ...hand, joints: outside }])).toEqual({
    trackedInZone: false,
    visibilityReason: "zone-out",
  });
});

it("reports one duration per request and preserves its return or failure", async () => {
  let now = 1;
  const report = vi.fn();
  const call = (run: () => Promise<number | undefined>) =>
    timeRequest(() => now, run, report);
  const result = call(() => Promise.resolve(5));
  now = 12;
  expect(await result).toBe(5);
  await call(() => Promise.resolve(undefined));
  const timeout = new DOMException("Late", "TimeoutError");
  await expect(call(() => Promise.reject(timeout))).rejects.toBe(timeout);
  await expect(call(() => Promise.reject(Error("Offline")))).rejects.toThrow(
    "Offline",
  );
  expect(report.mock.calls).toEqual([
    [{ ms: 11, status: "ok" }, 5],
    [{ ms: 0, status: "error" }, undefined],
    [{ ms: 0, status: "timeout" }, undefined],
    [{ ms: 0, status: "error" }, undefined],
  ]);
});
