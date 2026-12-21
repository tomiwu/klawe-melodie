import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { planTwoHands } from "../src/hand/two-hands";
import { songById } from "../test/support/songs";
import { installFakeMidi, replay } from "./replay";

const HAND = "#hand";
const HAND_VIEW = "Pokaż ułożenie rąk";
const REPLAY_FACTOR = 0.3;
const SLOW_MS = 60_000;
const NOTE_ON = 0x90;

async function openHome(page: Page): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
}

async function startCichaNoc(page: Page, method: string): Promise<void> {
  await openSettings(page);
  await page.getByRole("switch", { name: HAND_VIEW }).check();
  await page.getByRole("button", { name: method, exact: true }).click();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
}

async function watchHands(page: Page): Promise<void> {
  await page.evaluate((selector) => {
    const seen = new Set<string>();
    Object.defineProperty(window, "__handSeen", { value: seen });
    const box = document.querySelector(selector);
    if (box === null) return;
    const note = (): void => {
      const hand = box.getAttribute("data-hand");
      if (hand) seen.add(hand);
    };
    note();
    new MutationObserver(note).observe(box, { attributes: true });
  }, HAND);
}

const handsSeen = (page: Page) =>
  page.evaluate(() => [...window.__handSeen].sort());

const bars = (page: Page) => page.evaluate(() => window.__playBars?.() ?? []);

const hand = (page: Page) => page.evaluate(() => window.__playHand?.());

test("the home screen has Palcowanie with three methods, one hand by default, and keeps the choice", async ({
  page,
}) => {
  await openHome(page);
  await openSettings(page);
  await expect(page.getByText("Palcowanie", { exact: true })).toBeVisible();
  const one = page.getByRole("button", { name: "Jedna ręka", exact: true });
  const two = page.getByRole("button", {
    name: "Dwie ręce na zmianę",
    exact: true,
  });
  const none = page.getByRole("button", { name: "Bez palców", exact: true });
  await expect(one).toHaveAttribute("aria-pressed", "true");
  await two.click();
  await expect(two).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await openSettings(page);
  await expect(
    page.getByRole("button", { name: "Dwie ręce na zmianę", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(none).toHaveAttribute("aria-pressed", "false");
});

test("Dwie ręce na zmianę: Cicha noc ends with Brawo! and the badges show L and P", async ({
  page,
}) => {
  await openHome(page);
  await startCichaNoc(page, "Dwie ręce na zmianę");
  await watchHands(page);
  await replay(page, "cicha-noc-correct", REPLAY_FACTOR);
  await expect(page.getByText("Brawo!")).toBeVisible();
  expect(await handsSeen(page)).toEqual(["L", "R"]);
});

test("Dwie ręce na zmianę: the bar and the hand show L, then P with a mirrored left hand", async ({
  page,
}) => {
  const notes = songById("cicha-noc").notes;
  const plan = planTwoHands(notes.map((note) => note.pitch));
  const firstRight = plan.findIndex((step) => step.hand === "R");
  const first = notes[0]?.pitch ?? 0;
  await openHome(page);
  await startCichaNoc(page, "Dwie ręce na zmianę");
  await expect
    .poll(
      async () => (await bars(page)).find((bar) => bar.pitch === first)?.hand,
      {
        timeout: SLOW_MS,
      },
    )
    .toBe("L");
  expect(await hand(page)).toMatchObject({ hand: "L", mirrored: true });
  const events = notes.slice(0, firstRight).map((note, at) => ({
    t: at,
    data: [NOTE_ON, note.pitch, 90],
  }));
  await page.evaluate(
    (data) => window.__midiReplay({ name: "turn", events: data }, 1),
    events,
  );
  const target = notes[firstRight]?.pitch ?? 0;
  await expect
    .poll(
      async () => (await bars(page)).find((bar) => bar.pitch === target)?.hand,
      {
        timeout: SLOW_MS,
      },
    )
    .toBe("R");
  expect(await hand(page)).toMatchObject({ hand: "R", mirrored: false });
});

test("Jedna ręka: the badges have no hand letter", async ({ page }) => {
  await openHome(page);
  await startCichaNoc(page, "Jedna ręka");
  await watchHands(page);
  await replay(page, "cicha-noc-correct", REPLAY_FACTOR);
  await expect(page.getByText("Brawo!")).toBeVisible();
  expect(await handsSeen(page)).toEqual([]);
});

test("Bez palców: no finger and no hand, and the song still ends with Brawo!", async ({
  page,
}) => {
  await openHome(page);
  await startCichaNoc(page, "Bez palców");
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "");
  await expect(page.locator(HAND)).toHaveAttribute("data-hand", "");
  expect(await page.evaluate(() => window.__playHand?.().visible)).toBe(false);
  await replay(page, "cicha-noc-correct", REPLAY_FACTOR);
  await expect(page.getByText("Brawo!")).toBeVisible();
});
