import { expect, test } from "@playwright/test";
import { pl } from "../src/i18n/pl";
import { installFakeMidi } from "./replay";

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

test("fast play isolates camera inference and keeps model services off", async ({
  page,
}) => {
  const services: string[] = [];
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (["8765", "8766", "8767"].includes(url.port)) services.push(url.href);
  });
  await installFakeMidi(page);
  await page.goto(
    "./?hands=procedural&view=matched&latency=fast&cloud=local&room=world&depthModel=1&wilorModel=1&mirageModel=1",
  );
  await page.getByRole("button", { name: pl.camera.skip, exact: true }).click();
  await expect(page.getByText(pl.latencyFast)).toBeVisible();
  await expect(page.locator('[data-id="viewpoint-matched"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("#camera video")).toHaveAttribute(
    "data-frame-ms",
    /^\d+$/,
  );
  const size = await page
    .locator("#camera video")
    .getAttribute("data-inference-size");
  const [width = 0, height = 0] = (size ?? "").split("x").map(Number);
  expect(width).toBeGreaterThan(0);
  expect(width).toBeLessThanOrEqual(640);
  expect(height).toBeLessThanOrEqual(360);
  expect(workers.some((url) => url.includes("hand-tracking-worker"))).toBe(
    true,
  );
  await page.evaluate(() =>
    window.__midiReplay({
      name: "key",
      events: [{ t: 0, data: [144, 64, 90] }],
    }),
  );
  await expect
    .poll(() => page.evaluate(() => window.__playKeyAngle(64)))
    .toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__cloudPoints())).toBe(0);
  expect(services).toEqual([]);
});

test("missing worker canvas leaves playback available", async ({ page }) => {
  await installFakeMidi(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, "OffscreenCanvas", { value: undefined });
  });
  await page.goto("./?view=matched&latency=fast");
  await expect(page.locator("#camera")).toContainText(pl.camera.errors.model);
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  expect(await page.evaluate(() => window.__handFrame())).toBeNull();
});
