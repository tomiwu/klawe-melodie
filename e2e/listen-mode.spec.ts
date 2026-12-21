import { expect, test } from "@playwright/test";
import { openSettings } from "./settings";
import { songById } from "../test/support/songs";
import { installFakeMidi, sentMessages } from "./replay";

const OUT_CHANNEL_KEY = "klawe-melodie.midi.outChannel";
const CHANNEL = 4;
const SONG_MS = 120_000;

test("Posłuchaj: the app plays Wśród nocnej ciszy on the saved channel", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.addInitScript(
    ([key, channel]) => {
      localStorage.setItem(key, channel);
    },
    [OUT_CHANNEL_KEY, String(CHANNEL)] as const,
  );
  await page.clock.install();
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await openSettings(page);
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).uncheck();
  await page.getByRole("button", { name: "Posłuchaj", exact: true }).click();
  await page.locator('input[data-id="speed"]').fill("100");
  await page
    .getByRole("button", { name: "Wśród nocnej ciszy", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Wśród nocnej ciszy" }),
  ).toBeVisible();

  await page.clock.runFor(SONG_MS);
  await expect(page.getByText("Brawo!")).toBeVisible();

  const pairs = songById("wsrod-nocnej-ciszy").notes.flatMap((note) => [
    [0x90 + CHANNEL - 1, note.pitch, 90],
    [0x80 + CHANNEL - 1, note.pitch, 0],
  ]);
  expect(await sentMessages(page)).toEqual([
    [0xc0 + CHANNEL - 1, 0],
    ...pairs,
    [0xb0 + CHANNEL - 1, 123, 0],
  ]);

  const stamps = await page.evaluate(() => window.__midiOutStamps);
  expect(stamps.every((stamp) => stamp !== null)).toBe(true);
  const times = stamps.map((stamp) => stamp ?? 0);
  expect(times).toEqual([...times].sort((a, b) => a - b));
});
