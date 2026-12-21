import { expect, test } from "@playwright/test";
import { openSettings } from "./settings";

const C_RED = [0xe5, 0x39, 0x35];

async function pixelAtHitLine(
  page: import("@playwright/test").Page,
): Promise<number[]> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#stage");
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return [];
    const lane = canvas.width / 15;
    const x = Math.round(lane * 0.15);
    const y = Math.round(canvas.height * 0.85) - 3;
    return Array.from(context.getImageData(x, y, 1, 1).data);
  });
}

test("Demo: the C block reaches the hit line in colour #E53935", async ({
  page,
}) => {
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("button", { name: "Demo" }).click();
  await expect(page.locator("#stage")).toBeVisible();
  await expect
    .poll(async () => (await pixelAtHitLine(page)).slice(0, 3), {
      timeout: 2000,
      intervals: [30],
    })
    .toEqual(C_RED);
});

test("a click on the canvas ends the demo", async ({ page }) => {
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("button", { name: "Demo" }).click();
  await page.locator("#stage").click();
  await expect(page.locator("#stage")).toBeHidden();
  await expect(page.getByRole("button", { name: "Demo" })).toBeVisible();
});
