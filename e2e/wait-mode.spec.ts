import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi, replay } from "./replay";

// The app shows the index of the current note in a hidden attribute.
const INDEX = "#app[data-note-index]";

async function startCichaNoc(page: Page): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  // The default mode is "Poczekaj na mnie".
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
}

test("the right notes of Cicha noc end with Brawo!", async ({ page }) => {
  await startCichaNoc(page);
  await expect(page.locator(INDEX)).toHaveAttribute("data-note-index", "0");
  await replay(page, "cicha-noc-correct", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
});

test("wrong notes do not move the note index", async ({ page }) => {
  await startCichaNoc(page);
  await replay(page, "wrong-notes", 0.2);
  await expect(page.locator("#app")).toHaveAttribute("data-midi-in", "10");
  await expect(page.locator(INDEX)).toHaveAttribute("data-note-index", "0");
  await expect(page.getByText("Brawo!")).toHaveCount(0);
});

test("the target key is highlighted and moves on", async ({ page }) => {
  await startCichaNoc(page);
  // Cicha noc starts with sol (67), then la (69).
  const sol = page.locator('#keyboard .key[data-midi="67"]');
  const la = page.locator('#keyboard .key[data-midi="69"]');
  await expect(sol).toHaveAttribute("data-target", "");
  await page.evaluate(() =>
    window.__midiReplay(
      { name: "one", events: [{ t: 0, data: [0x90, 67, 90] }] },
      1,
    ),
  );
  await expect(page.locator(INDEX)).toHaveAttribute("data-note-index", "1");
  await expect(sol).not.toHaveAttribute("data-target", "");
  await expect(la).toHaveAttribute("data-target", "");
});

test("hints off: no key is highlighted", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await page.getByRole("switch", { name: "Podpowiedzi" }).uncheck();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator(INDEX)).toHaveAttribute("data-note-index", "0");
  await expect(page.locator("#keyboard .key[data-target]")).toHaveCount(0);
});

test("Znajdź kolor: Lulajże Jezuniu one octave lower ends with Brawo!", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await page
    .getByRole("button", { name: "Lulajże Jezuniu", exact: true })
    .click();
  await page.getByRole("button", { name: "Znajdź kolor" }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator(INDEX)).toHaveAttribute("data-note-index", "0");
  // The song starts with mi (64). Every mi of the keyboard is a target.
  await expect(page.locator('#keyboard .key[data-midi="64"]')).toHaveAttribute(
    "data-target",
    "",
  );
  await expect(page.locator('#keyboard .key[data-midi="76"]')).toHaveAttribute(
    "data-target",
    "",
  );
  await replay(page, "lulajze-jezuniu-octave-lower", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
});

test("the right notes of Przybieżeli do Betlejem end with Brawo!", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await page
    .getByRole("button", { name: "Przybieżeli do Betlejem", exact: true })
    .click();
  // The default mode is "Poczekaj na mnie".
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(
    page.getByRole("heading", { name: "Przybieżeli do Betlejem" }),
  ).toBeVisible();
  await expect(page.locator(INDEX)).toHaveAttribute("data-note-index", "0");
  await replay(page, "przybiezeli-do-betlejem-correct", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
});
