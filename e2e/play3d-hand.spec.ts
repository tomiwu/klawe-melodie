import { expect, test, type Page } from "@playwright/test";
import { HIT_Z } from "../src/play3d/timing";
import { songById } from "../test/support/songs";
import { installFakeMidi, replay } from "./replay";

const HAND = "#hand";
const OPTION = "Pokaż ułożenie rąk";
const SLOW_FRAMES_TIMEOUT_MS = 60_000;
const SAMPLED_FRAMES = 300;
const PERCENTILE = 0.95;
const NOTE_ON = 0x90;

async function open3d(page: Page, song: string, mode: string): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await page.getByRole("switch", { name: OPTION }).check();
  await page.getByRole("button", { name: song, exact: true }).click();
  await page.getByRole("button", { name: mode, exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
}

const hand = (page: Page) => page.evaluate(() => window.__playHand?.());

const bars = (page: Page) => page.evaluate(() => window.__playBars?.() ?? []);

async function startSampler(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen = { flash: 0, wrong: 0, pulse: 0, glow: 0 };
    Object.defineProperty(window, "__padSeen", { value: seen });
    const sample = (): void => {
      for (const pad of window.__playPads?.() ?? []) {
        seen.flash = Math.max(seen.flash, pad.flash);
        seen.wrong = Math.max(seen.wrong, pad.wrong);
        seen.pulse = Math.max(seen.pulse, pad.pulse);
        seen.glow = Math.max(seen.glow, pad.glow ? 1 : 0);
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
}

const seen = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __padSeen: {
            flash: number;
            wrong: number;
            pulse: number;
            glow: number;
          };
        }
      ).__padSeen,
  );

test("Poczekaj na mnie: the hand is at P5 with finger 3, the bar has the same number, the pad pulses", async ({
  page,
}, testInfo) => {
  await open3d(page, "Cicha noc", "Poczekaj na mnie");
  await startSampler(page);
  const first = songById("cicha-noc").notes[0]?.pitch ?? 0;
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "3");
  await expect(page.locator(HAND)).toHaveAttribute("data-position", "4");
  await expect
    .poll(async () => (await hand(page))?.finger, {
      timeout: SLOW_FRAMES_TIMEOUT_MS,
    })
    .toBe(3);
  await expect
    .poll(
      async () => (await bars(page)).find((bar) => bar.pitch === first)?.frontZ,
      { timeout: SLOW_FRAMES_TIMEOUT_MS },
    )
    .toBe(HIT_Z);
  const bar = (await bars(page)).find((item) => item.pitch === first);
  expect(bar?.finger).toBe(3);
  expect((await hand(page))?.visible).toBe(true);
  await expect.poll(async () => (await seen(page)).pulse).toBeGreaterThan(0);
  const path = testInfo.outputPath("play3d-hand-first-note.png");
  await page.screenshot({ path });
  await testInfo.attach("play3d-hand-first-note.png", {
    path,
    contentType: "image/png",
  });
});

test("a correct key moves the hand to the next finger and flashes the pad", async ({
  page,
}) => {
  await open3d(page, "Cicha noc", "Poczekaj na mnie");
  await startSampler(page);
  await page.evaluate(
    (on) =>
      window.__midiReplay(
        { name: "one", events: [{ t: 0, data: [on, 67, 90] }] },
        1,
      ),
    NOTE_ON,
  );
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "4");
  await expect.poll(async () => (await seen(page)).flash).toBeGreaterThan(0.3);
  await expect
    .poll(async () => (await hand(page))?.finger, {
      timeout: SLOW_FRAMES_TIMEOUT_MS,
    })
    .toBe(4);
});

test("a wrong key flashes the pad red and keeps the expected finger number on the hand and on the bar", async ({
  page,
}) => {
  await open3d(page, "Cicha noc", "Poczekaj na mnie");
  await startSampler(page);
  const first = songById("cicha-noc").notes[0]?.pitch ?? 0;
  await replay(page, "wrong-notes", 0.2);
  await expect(page.locator("#app")).toHaveAttribute("data-midi-in", "10");
  await expect.poll(async () => (await seen(page)).wrong).toBeGreaterThan(0.3);
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "3");
  await expect(page.locator(HAND)).toHaveAttribute("data-pitch", String(first));
  expect((await hand(page))?.finger).toBe(3);
  const bar = (await bars(page)).find((item) => item.pitch === first);
  expect(bar?.finger).toBe(3);
});

test("Posłuchaj: the pad flashes when a note starts and the bar shows the finger", async ({
  page,
}) => {
  await open3d(page, "Cicha noc", "Posłuchaj");
  await startSampler(page);
  await expect
    .poll(async () => (await seen(page)).flash, {
      timeout: SLOW_FRAMES_TIMEOUT_MS,
    })
    .toBeGreaterThan(0.3);
  expect((await seen(page)).glow).toBe(1);
  expect((await hand(page))?.visible).toBe(true);
});

test("frame time of the 3D play view", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await open3d(page, "Cicha noc", "Posłuchaj");
  const times = await page.evaluate(
    (count) =>
      new Promise<number[]>((resolve) => {
        const stamps: number[] = [];
        const step = (now: number): void => {
          stamps.push(now);
          if (stamps.length > count) {
            resolve(stamps.slice(1).map((at, i) => at - (stamps[i] ?? at)));
          } else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    SAMPLED_FRAMES,
  );
  const sorted = [...times].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * PERCENTILE)] ?? 0;
  const text = `frames ${String(times.length)}, median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`;
  console.log(`FRAME TIME ${text}`);
  testInfo.annotations.push({ type: "frame-time", description: text });
  expect(times).toHaveLength(SAMPLED_FRAMES);
});
