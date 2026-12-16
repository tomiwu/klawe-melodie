import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi, removeWebMidi } from "./fake-midi";
import { replay } from "./replay";

// Test hook: the notes that the input bus carried.
declare global {
  interface Window {
    __noteEvents: { type: string; note: number; velocity: number }[];
  }
}

const SWITCH = { name: "Pokaż klawiaturę na ekranie" };

const noteEvents = (page: Page) =>
  page.evaluate(() =>
    window.__noteEvents.map((e) => `${e.type}:${String(e.note)}`),
  );

const keyboardHeight = (page: Page) =>
  page.locator("#keyboard").evaluate((el) => el.getBoundingClientRect().height);

test("computer key A makes noteOn 60 on the bus", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  await page.keyboard.press("A");
  expect(await noteEvents(page)).toEqual(["noteOn:60", "noteOff:60"]);
});

test("a held computer key sends one noteOn", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  await page.keyboard.down("A");
  await page.keyboard.down("A");
  await page.keyboard.down("A");
  await page.keyboard.up("A");
  expect(await noteEvents(page)).toEqual(["noteOn:60", "noteOff:60"]);
});

test("a click on the on-screen key E4 makes noteOn 64", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await page.locator('#keyboard [data-midi="64"]').click();
  expect(await noteEvents(page)).toEqual(["noteOn:64", "noteOff:64"]);
});

test("the keyboard is shown without a MIDI input", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(page.locator("#keyboard")).toBeVisible();
  await expect(page.getByRole("switch", SWITCH)).toBeChecked();
  expect(await keyboardHeight(page)).toBeGreaterThan(0);
});

test("the keyboard is hidden with a MIDI input", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await expect(page.locator("#keyboard")).toBeHidden();
  await expect(page.getByRole("switch", SWITCH)).not.toBeChecked();
});

test("the switch hides the keyboard and its height becomes 0", async ({
  page,
}) => {
  await removeWebMidi(page);
  await page.goto("./");
  expect(await keyboardHeight(page)).toBeGreaterThan(0);
  await page.getByRole("switch", SWITCH).click();
  await expect(page.locator("#keyboard")).toHaveCSS("display", "none");
  expect(await keyboardHeight(page)).toBe(0);
  await page.getByRole("switch", SWITCH).click();
  expect(await keyboardHeight(page)).toBeGreaterThan(0);
});

test("the switch shows the keyboard when a MIDI input is connected", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("./");
  await page.getByRole("switch", SWITCH).click();
  await expect(page.locator("#keyboard")).toBeVisible();
});

test("replayed MIDI notes reach the bus", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await replay(page, "scale-c-major", 0.1);
  const events = await noteEvents(page);
  expect(events).toHaveLength(16);
  expect(events[0]).toBe("noteOn:60");
});
