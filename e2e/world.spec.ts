import { expect, test } from "@playwright/test";
import { pl } from "../src/i18n/pl";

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
