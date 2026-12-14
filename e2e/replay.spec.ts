import { expect, test } from "@playwright/test";
import { installFakeMidi, replay, sentMessages } from "./replay";

// The app shows the count in a hidden attribute (test hook).
const COUNTER = "#app[data-midi-in]";

test("replays the C major scale into the app", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await replay(page, "scale-c-major");
  await expect(page.locator(COUNTER)).toHaveAttribute("data-midi-in", "16");
  expect(await sentMessages(page)).toEqual([]);
});

test("replays the wrong notes into the app", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await replay(page, "wrong-notes", 0.2);
  await expect(page.locator(COUNTER)).toHaveAttribute("data-midi-in", "10");
});
