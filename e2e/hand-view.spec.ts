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
  // The bottom keyboard is hidden: the target key is in the hand view data.
  await expect(page.locator(HAND)).toHaveAttribute("data-pitch", "67");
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

async function showKeyboardOption(page: Page, on: boolean): Promise<void> {
  const option = page.getByRole("switch", {
    name: "Pokaż klawiaturę na ekranie",
  });
  await option.setChecked(on);
}

for (const saved of [true, false]) {
  test(`3D view ready, saved keyboard choice ${String(saved)}: the bottom keyboard is hidden`, async ({
    page,
  }) => {
    await installFakeMidi(page);
    await page.goto("./");
    await expect(
      page.getByText("Klawiatura podłączona: GO:KEYS"),
    ).toBeVisible();
    await showKeyboardOption(page, saved);
    await page.getByRole("switch", { name: OPTION }).check();
    await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
    await page.getByRole("button", { name: "Graj" }).click();
    await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
    await expect(page.locator("#keyboard")).toBeHidden();
    // The target row stays at the bottom edge of the canvas.
    const box = await page.locator("#stage").boundingBox();
    const height = page.viewportSize()?.height ?? 0;
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeCloseTo(height, 0);
    // MIDI input keeps working with no bottom keyboard.
    await replay(page, "wrong-notes", 0.2);
    await expect(page.locator("#app")).toHaveAttribute("data-midi-in", "10");
    // The saved choice is not changed: back on the home screen it applies.
    await page.getByRole("button", { name: "Wróć" }).click();
    await expect(page.locator("#keyboard")).toBeVisible({ visible: saved });
  });
}

test("3D view off: the bottom keyboard stays on the play screen", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await showKeyboardOption(page, true);
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator("#keyboard")).toBeVisible();
});

test("no WebGL: the bottom keyboard stays as chosen", async ({ page }) => {
  await page.addInitScript(() => {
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
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await showKeyboardOption(page, true);
  await page.getByRole("switch", { name: OPTION }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "unavailable");
  await expect(page.locator("#keyboard")).toBeVisible();
});

// The strip colours of the white keys (the same function as the on-screen keys).
const STRIP_COLOURS = [
  "#E53935",
  "#FB8C00",
  "#FDD835",
  "#43A047",
  "#29B6F6",
  "#3949AB",
  "#8E24AA",
];
const TOLERANCE = 8;
const MIN_PIXELS = 30;

test("3D keys show the strip colours of the on-screen keys", async ({
  page,
}, testInfo) => {
  await openCichaNoc(page, true);
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
  const png = await page.locator(`${HAND} canvas`).screenshot();
  await testInfo.attach("hand-view.png", {
    body: png,
    contentType: "image/png",
  });
  // Count the pixels near each strip colour in the screenshot.
  const counts = await page.evaluate(
    async ({ data, colours, tolerance }) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (!context) return [];
      context.drawImage(bitmap, 0, 0);
      const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height);
      return colours.map((hex) => {
        const want = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
        let count = 0;
        for (let at = 0; at < pixels.data.length; at += 4) {
          if (
            want.every(
              (value, channel) =>
                Math.abs((pixels.data[at + channel] ?? 0) - value) <= tolerance,
            )
          )
            count += 1;
        }
        return count;
      });
    },
    {
      data: png.toString("base64"),
      colours: STRIP_COLOURS,
      tolerance: TOLERANCE,
    },
  );
  expect(counts).toHaveLength(STRIP_COLOURS.length);
  for (const count of counts) expect(count).toBeGreaterThan(MIN_PIXELS);
});
