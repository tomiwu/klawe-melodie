import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_BACK_Z } from "../src/play3d/camera";
import { openSettings } from "./settings";
import { installFakeMidi } from "./replay";

const TOOLBAR = '[role="toolbar"][aria-label="Widok kamery 3D"]';
const LABELS = {
  top: "Z góry",
  player: "Od gracza",
  side: "Z boku",
  front: "Z przodu",
} as const;
type Name = keyof typeof LABELS;

declare global {
  interface Window {
    __cloudPoints: () => number;
  }
}

async function openReady(page: Page, cloud = false): Promise<void> {
  await installFakeMidi(page);
  await page.goto(`./?hands=fixture&still${cloud ? "&cloud=fixture" : ""}`);
  await openSettings(page);
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands().length))
    .toBe(2);
  await page.evaluate(() =>
    window.__midiReplay({
      name: "hold",
      events: [{ t: 0, data: [144, 64, 90] }],
    }),
  );
}

const button = (page: Page, name: Name) =>
  page.locator(TOOLBAR).getByRole("button", { name: LABELS[name] });

async function shot(page: Page, path: string): Promise<Buffer> {
  await page.waitForTimeout(400);
  return page.screenshot({ path });
}

async function expectPressed(page: Page, active: Name | null): Promise<void> {
  for (const name of Object.keys(LABELS) as Name[])
    await expect(button(page, name)).toHaveAttribute(
      "aria-pressed",
      String(name === active),
    );
}

test("the point layer shares the view with both hands and can be hidden", async ({
  page,
}, testInfo) => {
  await openReady(page, true);
  const toggle = page.locator('[data-id="cloud"]');
  const count = () => page.evaluate(() => window.__cloudPoints());
  await expect.poll(count).toBeGreaterThan(8000);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__trackedHands().filter((p) => p.visible).length,
      ),
    )
    .toBe(2);
  await button(page, "player").click();
  const withPoints = await shot(page, testInfo.outputPath("hands-points.png"));
  await toggle.click();
  await expect.poll(count).toBe(0);
  expect(
    (await shot(page, testInfo.outputPath("hands-only.png"))).equals(
      withPoints,
    ),
  ).toBe(false);
  await toggle.click();
  await expect.poll(count).toBeGreaterThan(8000);
});

test("3D viewpoints and free orbit", async ({ page }, testInfo) => {
  const shotPath = (file: string) => testInfo.outputPath(`${file}.png`);
  await openReady(page);
  await expect(page.getByText("Przeciągnij, aby obrócić widok.")).toBeVisible();
  const box = await page.locator("#hand canvas").boundingBox();
  const size = page.viewportSize();
  expect(box).toEqual({
    x: 0,
    y: 0,
    width: size?.width,
    height: size?.height,
  });
  await expectPressed(page, "top");
  const visibleBars = () => page.evaluate(() => window.__playBars?.().length);
  await expect.poll(visibleBars).toBeGreaterThan(0);
  const seen: Buffer[] = [await shot(page, shotPath("viewpoint-top"))];
  for (const name of ["player", "side", "front"] as const) {
    await button(page, name).click();
    await expectPressed(page, name);
    if (name === "front") {
      const bars = await page.evaluate(() => window.__playBars?.() ?? []);
      expect(bars.length).toBeGreaterThan(0);
      for (const bar of bars) expect(bar.frontZ).toBeLessThan(KEYBOARD_BACK_Z);
    }
    const image = await shot(page, shotPath(`viewpoint-${name}`));
    for (const earlier of seen) expect(image.equals(earlier)).toBe(false);
    seen.push(image);
  }
  await button(page, "player").click();
  await expect.poll(visibleBars).toBeGreaterThan(0);
  const before = await shot(page, shotPath("viewpoint-player"));
  await page.mouse.move(640, 260);
  await page.mouse.down();
  await page.mouse.move(700, 280, { steps: 6 });
  await page.mouse.move(780, 300, { steps: 6 });
  await page.mouse.up();
  await page.mouse.wheel(0, -300);
  await expectPressed(page, null);
  const free = await shot(page, shotPath("viewpoint-free-orbit"));
  expect(free.equals(before)).toBe(false);
  await button(page, "top").click();
  await expectPressed(page, "top");
  const again = await shot(page, shotPath("viewpoint-top-again"));
  expect(again.equals(free)).toBe(false);
  await expect(button(page, "top")).toHaveAttribute("aria-pressed", "true");
});
