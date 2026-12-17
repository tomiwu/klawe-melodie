import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { pl } from "../src/i18n/pl";
import { readSession } from "../src/tracking/session";
import { installFakeMidi } from "./fake-midi";

test("opens the world view without a camera", async ({ page }) => {
  await page.goto("?debug=1&offline=1");
  const toggle = page.getByRole("button", { name: pl.tracking.world });
  await toggle.click();
  const caption = page.locator(".world figcaption");
  await expect(caption).toContainText(pl.tracking.projection);
  await expect(caption).toContainText("/61");
  await toggle.click();
  await expect(caption).toBeHidden();
});

test("changes the confidence threshold and camera frame delay offline", async ({
  page,
}) => {
  await page.goto("?debug=1&offline=1");
  const threshold = page.getByRole("slider", { name: pl.tracking.threshold });
  const latency = page.getByRole("combobox", { name: pl.tracking.latency });
  await expect(threshold).toHaveValue("0.35");
  await threshold.fill("0.81");
  await expect(threshold).toHaveValue("0.81");
  await expect(latency).toHaveValue("0");
  await latency.selectOption("2");
  await expect(latency).toHaveValue("2");
});

test("records the initial controls and restores changes in replay", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("?debug=1&hands=fixture&still");
  const ui = pl.tracking;
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const threshold = page.getByRole("slider", { name: ui.threshold });
  const latency = page.getByRole("combobox", { name: ui.latency });
  await threshold.fill("0.4");
  await click(ui.start);
  await expect
    .poll(() => page.evaluate(() => window.__handFrame()?.hands.length))
    .toBe(2);
  await threshold.fill("0.8");
  await latency.selectOption("1");
  await click(ui.stop);
  const download = page.waitForEvent("download");
  await click(ui.save);
  const path = await (await download).path();
  const session = readSession(readFileSync(path, "utf8"));
  expect(session.controls).toEqual({ threshold: 0.4, latency: 0 });
  expect(
    session.entries.filter((e) => e.kind === "controls").at(-1),
  ).toMatchObject({ value: { threshold: 0.8, latency: 1 } });
  await page.goto("?debug=1&offline=1");
  await page.locator("#monitor input[type=file]").setInputFiles(path);
  await expect(page.getByRole("button", { name: pl.live.back })).toBeVisible();
  await click(ui.replay);
  await expect(latency).toHaveValue("1");
  await expect(threshold).toHaveValue("0.8");
});
