import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { readSession } from "../src/tracking/session";
import { installFakeMidi } from "./fake-midi";

test("both recording modes export data without a camera", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1&hands=fixture&still");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  for (const mode of ["Nagraj sesję", "Test na żywo"]) {
    await button(mode).click();
    await expect(page.locator("#monitor")).toContainText("Wideo niedostępne");
    await expect
      .poll(() => page.evaluate(() => window.__handFrame()?.hands.length))
      .toBe(2);
    await button("Zatrzymaj sesję").click();
    await expect(button("Zapisz wideo")).toBeHidden();
    const download = page.waitForEvent("download");
    await button("Zapisz sesję").click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      /^hand-session-\d{8}-\d{6}\.json$/,
    );
    const session = readSession(readFileSync(await file.path(), "utf8"));
    expect(session.videoStartMs).toBeUndefined();
    expect(session.entries.some((e) => e.kind === "camera")).toBe(true);
  }
});

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
test.describe("browser camera stream", () => {
  test("saves matching video and JSON and opens both files offline", async ({
    page,
  }) => {
    await installFakeMidi(page);
    await page.goto("./?debug=1");
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("switch", { name: "Sprawdzaj palce kamerą" }),
    ).toBeVisible();
    await click("Nagraj sesję");
    await expect(page.locator("#monitor")).toContainText("Nagrywam wideo");
    await expect
      .poll(() => page.evaluate(() => window.__handFrame() !== null))
      .toBe(true);
    await click("Zatrzymaj sesję");
    const save = async (name: string) => {
      const download = page.waitForEvent("download");
      await click(name);
      return download;
    };
    const json = await save("Zapisz sesję");
    const movie = await save("Zapisz wideo");
    expect(movie.suggestedFilename()).toBe(
      json.suggestedFilename().replace(".json", ".webm"),
    );
    const session = readSession(readFileSync(await json.path(), "utf8"));
    expect(session.videoMimeType).toBe("video/webm;codecs=vp8");
    expect(session.videoStartMs).toBeGreaterThanOrEqual(
      session.sessionStartMs ?? Infinity,
    );
    expect(session.videoFirstDataMs).toBeGreaterThanOrEqual(
      session.videoStartMs ?? Infinity,
    );
    expect(session.entries.some((e) => e.kind === "videoFrame")).toBe(true);
    expect(session.entries.some((e) => e.kind === "camera" && !!e.raw)).toBe(
      true,
    );
    await page.goto("./?debug=1&offline=1");
    await page
      .locator("#monitor input[type=file]")
      .setInputFiles(await json.path());
    await expect(
      page.getByRole("button", { name: "Zamknij odtwarzanie" }),
    ).toBeVisible();
    const pick = page.waitForEvent("filechooser");
    await click("Wczytaj wideo");
    await (await pick).setFiles(await movie.path());
    const video = page.locator("#monitor video");
    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth))
      .toBeGreaterThan(0);
    await click("Odtwórz");
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
  });
});
