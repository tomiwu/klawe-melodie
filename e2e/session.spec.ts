import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { openSettings } from "./settings";
import { installFakeMidi } from "./fake-midi";

const file = resolve("fixtures/camera/session-1.y4m");
test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${file}`,
    ],
  },
});

test("recorded session drives the two local skins with one real model", async ({
  page,
}, info) => {
  test.skip(
    !existsSync(file),
    "No local fixtures/camera/session-1.y4m recording",
  );
  await installFakeMidi(page);
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).check();
  await page.getByRole("switch", { name: "Śledź dłonie w 3D" }).check();
  await page.getByRole("button", { name: "Graj" }).click();
  await page.getByRole("button", { name: "Ukryj podgląd" }).click();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          window.__trackedHands().some((h) => h.state === "tracked"),
        ),
      { timeout: 60000 },
    )
    .toBe(true);
  expect(
    urls.filter((url) => url.endsWith("hand_landmarker.task")),
  ).toHaveLength(1);
  expect(urls.every((url) => new URL(url).hostname === "localhost")).toBe(true);
  const path = "astra-out/session.png";
  await page.locator("#hand canvas").screenshot({ path });
  await info.attach("Tracked hands", { path, contentType: "image/png" });
});
