import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi, replay } from "./replay";

const HAND = "#hand";
const OPTION = "Pokaż ułożenie rąk";

async function openCichaNoc(page: Page, handView: boolean): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  if (handView) await page.getByRole("switch", { name: OPTION }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
}

test("the option is off by default and survives a reload", async ({ page }) => {
  await page.goto("./");
  const option = page.getByRole("switch", { name: OPTION });
  await expect(option).not.toBeChecked();
  await option.check();
  await page.reload();
  await expect(page.getByRole("switch", { name: OPTION })).toBeChecked();
});

test("option off: no hand view and no 3D scene", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "script") scripts.push(request.url());
  });
  await openCichaNoc(page, false);
  await expect(page.locator(HAND)).toBeHidden();
  await expect(page.locator(HAND)).not.toHaveAttribute("data-state", /.+/);
  expect(scripts.filter((url) => /three/i.test(url))).toEqual([]);
});

test("option on: the 3D hand view shows finger 5 on G4 and follows the song", async ({
  page,
}) => {
  await openCichaNoc(page, true);
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
  await expect(page.locator(HAND)).toBeVisible();
  await expect(page.locator(`${HAND} canvas`)).toBeVisible();
  // Cicha noc starts with G4 (finger 5 in P1), then A4 (move to P2, finger 2).
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "5");
  await expect(page.locator(HAND)).toHaveAttribute("data-position", "0");
  await page.evaluate(() =>
    window.__midiReplay(
      { name: "one", events: [{ t: 0, data: [0x90, 67, 90] }] },
      1,
    ),
  );
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "2");
  await expect(page.locator(HAND)).toHaveAttribute("data-position", "1");
});

test("option on: a wrong key keeps the expected finger and key", async ({
  page,
}) => {
  await openCichaNoc(page, true);
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
  await replay(page, "wrong-notes", 0.2);
  await expect(page.locator("#app")).toHaveAttribute("data-midi-in", "10");
  await expect(page.locator(HAND)).toHaveAttribute("data-finger", "5");
  await expect(page.locator("#keyboard .key[data-midi='67']")).toHaveAttribute(
    "data-target",
    "",
  );
});

test("option on: the replayed song still ends with Brawo!", async ({
  page,
}) => {
  await openCichaNoc(page, true);
  await replay(page, "cicha-noc-correct", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
  await expect(page.locator(HAND)).toBeHidden();
});

test("no WebGL: the hand view stays hidden and the app works", async ({
  page,
}) => {
  await page.addInitScript(() => {
    // The original is called with the canvas as `this` below.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...rest: unknown[]
    ) {
      if (/webgl/.test(type)) return null;
      return (
        original as (this: HTMLCanvasElement, ...args: unknown[]) => unknown
      ).call(this, type, ...rest);
    } as typeof original;
  });
  await openCichaNoc(page, true);
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "unavailable");
  await expect(page.locator(HAND)).toBeHidden();
  await replay(page, "cicha-noc-correct", 0.1);
  await expect(page.getByText("Brawo!")).toBeVisible();
});
