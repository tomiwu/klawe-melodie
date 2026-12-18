import { expect, test } from "@playwright/test";
import { openSettings } from "./settings";
import { installFakeMidi, removeWebMidi } from "./fake-midi";

const NOTE_ON_CHANNEL_3 = 0x92;
const OUT_CHANNEL_KEY = "klawe-melodie.midi.outChannel";

test("shows the connected keyboard", async ({ page }) => {
  await installFakeMidi(page, "GO:KEYS");
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await openSettings(page);
  await expect(
    page.getByRole("button", { name: "Sprawdź kanał" }),
  ).toBeVisible();
});

test("shows the Polish message without Web MIDI", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(
    page.getByText("Ta przeglądarka nie obsługuje MIDI. Użyj Chrome lub Edge."),
  ).toBeVisible();
  await openSettings(page);
  await expect(page.getByRole("button", { name: "Sprawdź kanał" })).toHaveCount(
    0,
  );
});

test("the probe finds channel 3 and saves it", async ({ page }) => {
  await installFakeMidi(page, "GO:KEYS");
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("button", { name: "Sprawdź kanał" }).click();
  await page.waitForFunction(
    (status) => window.__midiOut.some((m) => m[0] === status && m[2] !== 0),
    NOTE_ON_CHANNEL_3,
  );
  await page.getByRole("button", { name: "Słyszę!" }).click();
  await expect(page.getByText("Czy słyszysz trzy dźwięki?")).toBeVisible();
  const noteOns = await page.evaluate(() =>
    window.__midiOut
      .map((m) => m[0] ?? 0)
      .filter((status) => status >= 0x90 && status < 0xa0),
  );
  expect(noteOns.slice(0, 3)).toEqual([0x90, 0x91, 0x92]);
  expect(noteOns.filter((status) => status === NOTE_ON_CHANNEL_3)).toHaveLength(
    4,
  );
  await page.getByRole("button", { name: "Tak" }).click();
  await expect(page.getByText("Zapisano kanał 3.")).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), OUT_CHANNEL_KEY),
  ).toBe("3");
});
