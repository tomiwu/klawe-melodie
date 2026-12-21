import { expect, type Page } from "@playwright/test";

export async function openSettings(page: Page): Promise<void> {
  const panel = page.locator('details[data-id="settings"]');
  const summary = panel.locator("summary");
  await expect(summary).toBeVisible();
  if ((await panel.getAttribute("open")) === null) await summary.click();
  await expect(panel).toHaveAttribute("open", "");
}
