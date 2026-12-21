import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { songById } from "../test/support/songs";
import { HIT_Z, UNITS_PER_SECOND } from "../src/play3d/timing";
import { installFakeMidi, replay } from "./replay";

const HAND = "#hand";
const OPTION = "Pokaż ułożenie rąk";
const NOTE_ON = 0x90;
const STEP_MS = 25;
const FRAME_MS = 16;
const CHECKED_NOTES = 2;
const SLOW_FRAMES_TIMEOUT_MS = 60_000;
const ONE_FRAME = (FRAME_MS / 1000) * UNITS_PER_SECOND;

async function open3d(
  page: Page,
  song: string,
  mode: string,
  clock = false,
): Promise<void> {
  await installFakeMidi(page);
  if (clock) {
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1000);
  }
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await openSettings(page);
  await page.getByRole("switch", { name: OPTION }).check();
  await page.getByRole("button", { name: mode, exact: true }).click();
  if (clock) await page.locator('input[data-id="speed"]').fill("100");
  await page.getByRole("button", { name: song, exact: true }).click();
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
}

const bars = (page: Page) => page.evaluate(() => window.__playBars?.() ?? []);

async function barOf(page: Page, pitch: number) {
  const all = await bars(page);
  return all
    .filter((bar) => bar.pitch === pitch)
    .sort((a, b) => b.frontZ - a.frontZ)[0];
}

async function waitForHitLine(page: Page, pitch: number): Promise<void> {
  await expect
    .poll(async () => (await barOf(page, pitch))?.frontZ, {
      timeout: SLOW_FRAMES_TIMEOUT_MS,
    })
    .toBe(HIT_Z);
}

const nowMs = (page: Page) => page.evaluate(() => performance.now());

async function noteOnStamps(page: Page): Promise<number[]> {
  return page.evaluate((noteOn) => {
    const stamps: number[] = [];
    window.__midiOut.forEach((data, index) => {
      const stamp = window.__midiOutStamps[index];
      if (((data[0] ?? 0) & 0xf0) === noteOn && stamp != null) {
        stamps.push(stamp);
      }
    });
    return stamps;
  }, NOTE_ON);
}

async function runUntilScheduled(page: Page, count: number): Promise<number[]> {
  let stamps = await noteOnStamps(page);
  while (stamps.length < count) {
    await page.clock.runFor(STEP_MS);
    stamps = await noteOnStamps(page);
  }
  return stamps;
}

test("Posłuchaj: the front end of each bar is on the hit line at the Note On time", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await open3d(page, "Wśród nocnej ciszy", "Posłuchaj", true);
  const notes = songById("wsrod-nocnej-ciszy").notes;
  for (let index = 0; index < CHECKED_NOTES; index += 1) {
    const stamps = await runUntilScheduled(page, index + 1);
    const stamp = stamps[index] ?? 0;
    const wait = stamp - (await nowMs(page));
    expect(wait).toBeGreaterThanOrEqual(0);
    await page.clock.runFor(wait);
    const bar = await barOf(page, notes[index]?.pitch ?? 0);
    expect(bar).toBeDefined();
    expect(Math.abs((bar?.frontZ ?? 99) - HIT_Z)).toBeLessThanOrEqual(
      ONE_FRAME,
    );
  }
});

test("Poczekaj na mnie: the bar waits with its front end on the hit line, the song ends with Brawo!", async ({
  page,
}) => {
  await open3d(page, "Cicha noc", "Poczekaj na mnie");
  const first = songById("cicha-noc").notes[0]?.pitch ?? 0;
  await waitForHitLine(page, first);
  await page.waitForTimeout(300);
  expect((await barOf(page, first))?.frontZ).toBe(HIT_Z);
  await replay(page, "cicha-noc-correct", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
});

test("Znajdź kolor: the 3D bars show and the song ends with Brawo!", async ({
  page,
}) => {
  await open3d(page, "Lulajże Jezuniu", "Znajdź kolor");
  await expect.poll(async () => (await bars(page)).length).toBeGreaterThan(0);
  await replay(page, "lulajze-jezuniu-octave-lower", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
});

test("a screenshot of the 3D bars in a waiting mode", async ({
  page,
}, testInfo) => {
  await open3d(page, "Cicha noc", "Poczekaj na mnie");
  const first = songById("cicha-noc").notes[0]?.pitch ?? 0;
  await waitForHitLine(page, first);
  const path = testInfo.outputPath("play3d-bars.png");
  await page.screenshot({ path });
  await testInfo.attach("play3d-bars.png", {
    path,
    contentType: "image/png",
  });
});
