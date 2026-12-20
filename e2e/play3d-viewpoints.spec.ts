import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { installFakeMidi } from "./replay";

const SHOTS = "/workspace/kp40-viewpoints";
const TOOLBAR = '[role="toolbar"][aria-label="Widok kamery 3D"]';
const LABELS = {
  top: "Z góry",
  player: "Od gracza",
  side: "Z boku",
  front: "Z przodu",
} as const;
type Name = keyof typeof LABELS;

async function openReady(page: Page): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./?hands=fixture&still");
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

async function shot(page: Page, file: string): Promise<Buffer> {
  await page.waitForTimeout(400);
  return page.screenshot({ path: `${SHOTS}/${file}.png` });
}

async function expectPressed(page: Page, active: Name | null): Promise<void> {
  for (const name of Object.keys(LABELS) as Name[])
    await expect(button(page, name)).toHaveAttribute(
      "aria-pressed",
      String(name === active),
    );
}

test("3D viewpoints and free orbit", async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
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
  const seen: Buffer[] = [await shot(page, "viewpoint-top")];
  for (const name of ["player", "side", "front"] as const) {
    await button(page, name).click();
    await expectPressed(page, name);
    const image = await shot(page, `viewpoint-${name}`);
    for (const earlier of seen) expect(image.equals(earlier)).toBe(false);
    seen.push(image);
  }
  await button(page, "player").click();
  const before = await shot(page, "viewpoint-player");
  await page.mouse.move(640, 260);
  await page.mouse.down();
  await page.mouse.move(700, 280, { steps: 6 });
  await page.mouse.move(780, 300, { steps: 6 });
  await page.mouse.up();
  await page.mouse.wheel(0, -300);
  await expectPressed(page, null);
  const free = await shot(page, "viewpoint-free-orbit");
  expect(free.equals(before)).toBe(false);
  await button(page, "top").click();
  await expectPressed(page, "top");
  const again = await shot(page, "viewpoint-top-again");
  expect(again.equals(free)).toBe(false);
  await expect(button(page, "top")).toHaveAttribute("aria-pressed", "true");
});
