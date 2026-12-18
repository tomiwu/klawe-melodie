import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { pl } from "../src/i18n/pl";
import { HIT_Z } from "../src/play3d/timing";
import { songById } from "../test/support/songs";
import { installFakeMidi } from "./fake-midi";
import { writeVirtualCamera } from "./virtual-camera";

const SONG = "Wśród nocnej ciszy";
const PLAYED_NOTES = 4;
const SLOW_FRAMES_TIMEOUT_MS = 60_000;
const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const HOLD_MS = 120;

function shot(
  page: Page,
  name: string,
  clip?: Parameters<Page["screenshot"]>[0],
) {
  const dir = process.env.SIM_SHOT_DIR;
  if (!dir) return Promise.resolve();
  mkdirSync(dir, { recursive: true });
  return page.screenshot({ ...clip, path: join(dir, name) }).then(() => {});
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

const bars = (page: Page) => page.evaluate(() => window.__playBars?.() ?? []);

const frontOf = async (page: Page, pitch: number) =>
  (await bars(page))
    .filter((bar) => bar.pitch === pitch)
    .sort((a, b) => b.frontZ - a.frontZ)[0]?.frontZ;

const glowing = async (page: Page, pitch: number) =>
  (await page.evaluate(() => window.__playPads?.() ?? [])).some(
    (pad) =>
      pad.pitch === pitch && (pad.glow || pad.flash > 0 || pad.pulse > 0),
  );

function press(page: Page, pitch: number) {
  return page.evaluate(
    ([note, on, off, hold]) =>
      window.__midiReplay({
        name: "sim",
        events: [
          { t: 0, data: [on, note, 90] },
          { t: hold, data: [off, note, 0] },
        ],
      }),
    [pitch, NOTE_ON, NOTE_OFF, HOLD_MS] as const,
  );
}

async function playNote(page: Page, index: number, pitch: number) {
  await expect
    .poll(() => frontOf(page, pitch), { timeout: SLOW_FRAMES_TIMEOUT_MS })
    .toBe(HIT_Z);
  const key = page.locator(`#keyboard .key[data-midi="${String(pitch)}"]`);
  await expect(key).toHaveAttribute("data-target", "");
  const done = press(page, pitch);
  await expect.poll(() => glowing(page, pitch)).toBe(true);
  await expect(page.locator("#app")).toHaveAttribute(
    "data-note-index",
    String(index + 1),
  );
  await done;
}

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-video-capture=${writeVirtualCamera()}`,
    ],
  },
});

test("detects both ArUco tags and opens the 3D world view", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto("?debug=1");
  await page
    .getByRole("button", { name: pl.tracking.start, exact: true })
    .click();
  await expect(page.getByText(pl.tracking.tags([0, 1]))).toBeVisible({
    timeout: 30_000,
  });
  await page
    .getByRole("button", { name: pl.tracking.world, exact: true })
    .click();
  const caption = page.locator(".world figcaption");
  await expect(caption).toContainText(pl.tracking.locked);
  await expect(page.locator(".world canvas")).toHaveAttribute(
    "data-tag-cells",
    "72",
  );
  await shot(page, "sim-aruco-world.png", { fullPage: true });
  expect(errors).toEqual([]);
});

test("plays the first notes of Wśród nocnej ciszy with simulated MIDI", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await installFakeMidi(page);
  await page.goto("./?hands=fixture");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await openSettings(page);
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).check();
  await page
    .getByRole("button", { name: "Poczekaj na mnie", exact: true })
    .click();
  await page.getByRole("button", { name: SONG, exact: true }).click();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.evaluate(() => window.__handFrame()?.hands.length))
    .toBe(2);
  await shot(page, "sim-play-frame1.png");
  const notes = songById("wsrod-nocnej-ciszy").notes.slice(0, PLAYED_NOTES);
  for (const [index, note] of notes.entries()) {
    await playNote(page, index, note.pitch);
    if (index === 2) {
      await shot(page, "sim-play-frame2.png");
      await shot(page, "hands-after-play.png");
      expect(
        await page.evaluate(() => window.__handFrame()?.hands.length),
      ).toBe(2);
      await shot(page, "hands-after-closeup.png", {
        clip: { x: 520, y: 580, width: 560, height: 320 },
      });
    }
  }
  await expect(page.locator("#app")).toHaveAttribute(
    "data-note-index",
    String(PLAYED_NOTES),
  );
  expect(errors).toEqual([]);
});
