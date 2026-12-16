import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { validateRecording } from "../src/midi/recording";
import { installFakeMidi, replay } from "./replay";

const PANEL = "#monitor";

test("the panel is not visible by default", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await expect(page.locator(PANEL)).toBeHidden();
});

test("Ctrl+Shift+M shows and hides the panel", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  await page.keyboard.press("Control+Shift+M");
  await expect(page.locator(PANEL)).toBeVisible();
  await expect(page.locator(PANEL)).toContainText(
    "Wejście: GO:KEYS | Wyjście: GO:KEYS",
  );
  await expect(page.locator(PANEL)).toContainText("Kanał wyjściowy: 1");
  await page.keyboard.press("Control+Shift+M");
  await expect(page.locator(PANEL)).toBeHidden();
});

test("?debug=1 shows the panel at start", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1");
  await expect(page.locator(PANEL)).toBeVisible();
});

test("the panel lists Note On C4 after the scale replay", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await replay(page, "scale-c-major", 0.1);
  await expect(page.locator(PANEL)).toContainText("Note On ch1 C4 v90");
  await expect(page.locator(PANEL)).toContainText("Note Off ch1 C5 v0");
});

test("records the replay and exports a valid recording", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Pobierz JSON" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Nagrywaj" }).click();
  await expect(page.getByText("Nagrywanie…")).toBeVisible();
  await replay(page, "scale-c-major", 0.1);
  await page.getByRole("button", { name: "Stop" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Pobierz JSON" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("monitor-recording.json");
  const path = await file.path();
  const result = validateRecording(JSON.parse(readFileSync(path, "utf8")));
  expect(result.ok).toBe(true);
  expect(result.ok && result.recording.events).toHaveLength(16);
});
