import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { pl } from "../src/i18n/pl";
import { readSession } from "../src/tracking/session";
import { tagFrame } from "../test/tag-frame";
import { installFakeMidi } from "./fake-midi";

declare global {
  interface Window {
    __skinOpacity?: () => (number | null)[];
  }
}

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

test("stores the marker size and clears the saved offset", async ({ page }) => {
  const ui = pl.tracking;
  await page.goto("?debug=1&offline=1");
  await expect(page.getByText(ui.noTags)).toBeVisible();
  const size = page.getByRole("combobox", { name: ui.tagSize });
  await expect(size).toHaveValue("25");
  await size.selectOption("20");
  await page.evaluate(() => {
    localStorage.setItem(
      "klawe-melodie.tagOffset",
      JSON.stringify({ dx: 2, dy: 1, dz: 0, yaw: 0 }),
    );
  });
  await page.reload();
  await expect(size).toHaveValue("20");
  await page.getByRole("button", { name: ui.resetOffset }).click();
  expect(
    await page.evaluate(() => localStorage.getItem("klawe-melodie.tagOffset")),
  ).toBeNull();
});

test("locks the camera on two markers and replays the world planes", async ({
  page,
}) => {
  const ui = pl.tracking;
  await installFakeMidi(page);
  await page.addInitScript(({ width, height, pixels }) => {
    navigator.mediaDevices.enumerateDevices = () =>
      Promise.resolve([{ kind: "videoinput" } as MediaDeviceInfo]);
    navigator.mediaDevices.getUserMedia = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const stream = canvas.captureStream();
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("No canvas");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "black";
      for (const i of pixels)
        ctx.fillRect(i % width, Math.floor(i / width), 1, 1);
      const timer = setInterval(() => {
        if (stream.active) ctx.fillRect(0, 0, 1, 1);
        else clearInterval(timer);
      }, 100);
      return Promise.resolve(stream);
    };
  }, tagFrame());
  await page.goto("?debug=1");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click(ui.start);
  await expect(page.getByText(ui.tags([0, 1]))).toBeVisible({ timeout: 30000 });
  await click(ui.world);
  const caption = page.locator(".world figcaption");
  await expect(caption).toContainText(ui.locked);
  await expect(page.locator(".world canvas")).toHaveAttribute(
    "data-tag-cells",
    "72",
  );
  await expect
    .poll(() => page.evaluate(() => window.__keyboardDetection().runs))
    .toBeGreaterThan(1);
  await click(ui.stop);
  const download = page.waitForEvent("download");
  await click(ui.save);
  const path = await (await download).path();
  const session = readSession(readFileSync(path, "utf8"));
  expect(
    session.entries.some(
      (e) => e.kind === "output" && e.value.poseSource === "aruco",
    ),
  ).toBe(true);
  await page.goto("?debug=1&offline=1");
  await page.locator("#monitor input[type=file]").setInputFiles(path);
  await expect(page.getByRole("button", { name: pl.live.back })).toBeVisible();
  await click(ui.world);
  await click(ui.replay);
  await expect(caption).toContainText(ui.locked);
  await expect(page.getByText(ui.tags([0, 1]))).toBeVisible();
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
  const opacity = page.getByRole("slider", { name: ui.opacity });
  const skin = () => page.evaluate(() => window.__skinOpacity?.());
  await expect(opacity).toHaveValue("75");
  await expect(opacity).toHaveAttribute("min", "25");
  await expect(opacity).toHaveAttribute("max", "100");
  await threshold.fill("0.4");
  await click(ui.start);
  await expect
    .poll(() => page.evaluate(() => window.__handFrame()?.hands.length))
    .toBe(2);
  await expect.poll(skin).toEqual([0.75, 0.75]);
  await opacity.fill("25");
  await expect.poll(skin).toEqual([0.25, 0.25]);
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
  await expect(opacity).toHaveValue("25");
  await expect.poll(skin).toEqual([0.25, 0.25]);
  await opacity.fill("100");
  await expect.poll(skin).toEqual([1, 1]);
});
