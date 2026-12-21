import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { installFakeMidi, removeWebMidi } from "./fake-midi";
import { replay } from "./replay";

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

test("computer key Z makes noteOn 60 on the bus", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  await page.keyboard.press("Z");
  expect(await noteEvents(page)).toEqual(["noteOn:60", "noteOff:60"]);
});

test("a held computer key sends one noteOn", async ({ page }) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  await page.keyboard.down("Z");
  await page.keyboard.down("Z");
  await page.keyboard.down("Z");
  await page.keyboard.up("Z");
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
  await openSettings(page);
  await expect(page.getByRole("switch", SWITCH)).toBeChecked();
  expect(await keyboardHeight(page)).toBeGreaterThan(0);
});

test("the keyboard is hidden with a MIDI input", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await expect(page.locator("#keyboard")).toBeHidden();
  await openSettings(page);
  await expect(page.getByRole("switch", SWITCH)).not.toBeChecked();
});

test("the switch hides the keyboard and its height becomes 0", async ({
  page,
}) => {
  await removeWebMidi(page);
  await page.goto("./");
  expect(await keyboardHeight(page)).toBeGreaterThan(0);
  await openSettings(page);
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
  await openSettings(page);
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

const CODE_FOR_NOTE = new Map<number, string>([
  [60, "KeyZ"],
  [62, "KeyX"],
  [64, "KeyC"],
  [65, "KeyV"],
  [67, "KeyB"],
  [69, "KeyN"],
  [71, "KeyM"],
  [72, "KeyQ"],
  [74, "KeyW"],
  [76, "KeyE"],
  [77, "KeyR"],
  [79, "KeyT"],
  [81, "KeyY"],
  [83, "KeyU"],
  [84, "KeyI"],
]);

test("every on-screen key shows the label of its computer key", async ({
  page,
}) => {
  await removeWebMidi(page);
  await page.goto("./");
  await expect(page.locator('#keyboard [data-midi="60"] .shortcut')).toHaveText(
    "Z",
  );
  await expect(page.locator('#keyboard [data-midi="73"] .shortcut')).toHaveText(
    "2",
  );
  await expect(page.locator("#keyboard .shortcut")).toHaveCount(25);
});

test("computer keys play Cicha noc above C5 and end with Brawo!", async ({
  page,
}) => {
  await removeWebMidi(page);
  await page.goto("./");
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
  const song = JSON.parse(
    readFileSync("public/songs/cicha-noc.json", "utf8"),
  ) as { steps: [number, number][] };
  expect(song.steps.some(([note]) => note > 72)).toBe(true);
  for (const [note] of song.steps) {
    const code = CODE_FOR_NOTE.get(note);
    if (code === undefined) throw new Error(`no key for note ${String(note)}`);
    await page.keyboard.press(code);
  }
  await expect(page.getByText("Brawo!")).toBeVisible();
});
