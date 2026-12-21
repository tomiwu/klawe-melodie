import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { installFakeMidi } from "./fake-midi";

const PREV = 36;
const NEXT = 38;
const PLAY_STOP = 40;
const POSITIONING = 93;
const RECORDING = 96;
const HOLD_WAIT_MS = 650;
const BRUSH_MS = 120;
const NOTE_ON = 0x90;
const NOTE_OFF = 0x80;
const SELECTED = '#app [data-id="song"] button[aria-pressed="true"]';
const TOAST = "#midi-toast";

async function send(page: Page, status: number, note: number): Promise<void> {
  await page.evaluate(
    ([data0, data1]) => {
      window.__midiSend([data0 ?? 0, data1 ?? 0, 90]);
    },
    [status, note],
  );
}

async function tap(page: Page, note: number): Promise<void> {
  await send(page, NOTE_ON, note);
  await send(page, NOTE_OFF, note);
}

async function holdKey(
  page: Page,
  note: number,
  ms = HOLD_WAIT_MS,
): Promise<void> {
  await send(page, NOTE_ON, note);
  await page.waitForTimeout(ms);
  await send(page, NOTE_OFF, note);
}

async function open(page: Page, path = "./"): Promise<void> {
  await installFakeMidi(page);
  await page.goto(path);
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
}

async function selectedTitle(page: Page): Promise<string> {
  return (await page.locator(SELECTED).textContent()) ?? "";
}

test("settings show the MIDI switch, the legend and keep the choice", async ({
  page,
}) => {
  await open(page);
  await openSettings(page);
  const toggle = page.getByRole("switch", {
    name: "Sterowanie z klawiatury MIDI",
  });
  await expect(toggle).toBeChecked();
  const legend = page.locator('[data-id="midi-controls-legend"]');
  await expect(legend).toContainText("C2 — Poprzednia kolęda");
  await expect(legend).toContainText("D2 — Następna kolęda");
  await expect(legend).toContainText(
    "E2 — Graj / Stop (przytrzymaj 0,5 s w trakcie gry)",
  );
  await expect(legend).toContainText(
    "A6 — Pozycjonowanie kamery (przytrzymaj 0,5 s)",
  );
  await expect(legend).toContainText(
    "C7 — Nagrywanie sesji (przytrzymaj 0,5 s)",
  );
  await toggle.uncheck();
  await page.reload();
  await openSettings(page);
  await expect(toggle).not.toBeChecked();
});

test("C2 and D2 switch the carol and show a toast", async ({ page }) => {
  await open(page);
  const first = await selectedTitle(page);
  await tap(page, NEXT);
  const second = await selectedTitle(page);
  expect(second).not.toBe(first);
  await expect(page.locator(TOAST)).toHaveText(`MIDI: ${second}`);
  await page.waitForTimeout(300);
  await tap(page, PREV);
  expect(await selectedTitle(page)).toBe(first);
  await expect(page.locator(TOAST)).toHaveText(`MIDI: ${first}`);
  await page.waitForTimeout(300);
  await tap(page, PREV);
  expect(await selectedTitle(page)).not.toBe(first);
});

test("E2 starts play, a brush keeps it and a hold stops it", async ({
  page,
}) => {
  await page.clock.install({ time: 0 });
  await page.clock.pauseAt(1000);
  await open(page);
  await tap(page, PLAY_STOP);
  await expect(page.locator(TOAST)).toHaveText("MIDI: Graj");
  await expect(page.locator("#app[data-note-index]")).toHaveAttribute(
    "data-note-index",
    "0",
  );
  await page.clock.fastForward(300);
  await send(page, NOTE_ON, PLAY_STOP);
  await page.clock.fastForward(BRUSH_MS);
  await send(page, NOTE_OFF, PLAY_STOP);
  await tap(page, PREV);
  await tap(page, NEXT);
  await page.clock.fastForward(HOLD_WAIT_MS);
  await expect(page.locator("#app")).toHaveAttribute("data-note-index", "0");
  await expect(page.getByRole("button", { name: "Wróć" })).toBeVisible();
  await expect(page.getByText("Brawo!")).toHaveCount(0);
  await send(page, NOTE_ON, PLAY_STOP);
  await page.clock.fastForward(HOLD_WAIT_MS);
  await send(page, NOTE_OFF, PLAY_STOP);
  await expect(page.locator(TOAST)).toHaveText("MIDI: Stop");
  await expect(page.locator(SELECTED)).toBeVisible();
});

test("a hold of A6 opens and closes the camera positioning", async ({
  page,
}) => {
  await open(page);
  await holdKey(page, POSITIONING);
  await expect(page.locator("body")).toHaveAttribute("data-lab", "free");
  await expect(page.locator(TOAST)).toHaveText("MIDI: Pozycjonowanie kamery");
  await page.waitForTimeout(300);
  await holdKey(page, POSITIONING);
  await expect(page.locator("body")).toHaveAttribute("data-lab", "");
  await expect(page.locator(TOAST)).toHaveText("MIDI: Koniec pozycjonowania");
  await expect(page.locator(SELECTED)).toBeVisible();
});

test("a brush of A6 does not open the positioning", async ({ page }) => {
  await open(page);
  await holdKey(page, POSITIONING, BRUSH_MS);
  await page.waitForTimeout(HOLD_WAIT_MS);
  await expect(page.locator("body")).not.toHaveAttribute("data-lab", "free");
});

test("A6 during play stops the song and opens the positioning", async ({
  page,
}) => {
  await open(page);
  await tap(page, PLAY_STOP);
  await expect(page.getByRole("button", { name: "Wróć" })).toBeVisible();
  await holdKey(page, POSITIONING);
  await expect(page.locator("body")).toHaveAttribute("data-lab", "free");
});

for (const path of ["./", "./?debug=1"]) {
  test(`a hold of C7 starts and stops the recording at ${path}`, async ({
    page,
  }) => {
    await open(page, path);
    await expect(page.locator("body")).toHaveAttribute(
      "data-session-recording",
      "false",
    );
    await holdKey(page, RECORDING);
    await expect(page.locator("body")).toHaveAttribute(
      "data-session-recording",
      "true",
    );
    await expect(page.locator(TOAST)).toHaveText("MIDI: Nagrywanie sesji…");
    if (path.includes("debug")) {
      await expect(
        page.getByRole("button", { name: "Zatrzymaj sesję" }),
      ).toBeEnabled();
    }
    await page.waitForTimeout(300);
    await holdKey(page, RECORDING);
    await expect(page.locator("body")).toHaveAttribute(
      "data-session-recording",
      "false",
    );
    await expect(page.locator(TOAST)).toHaveText("MIDI: Zatrzymano nagrywanie");
  });
}

test("with the switch off the control keys do nothing", async ({ page }) => {
  await open(page);
  await openSettings(page);
  await page
    .getByRole("switch", { name: "Sterowanie z klawiatury MIDI" })
    .uncheck();
  const first = await selectedTitle(page);
  await tap(page, NEXT);
  await tap(page, PLAY_STOP);
  await holdKey(page, POSITIONING);
  await holdKey(page, RECORDING);
  expect(await selectedTitle(page)).toBe(first);
  await expect(page.locator("body")).not.toHaveAttribute("data-lab", "free");
  await expect(page.locator("body")).toHaveAttribute(
    "data-session-recording",
    "false",
  );
  await expect(page.locator(TOAST)).toBeHidden();
});
