import { expect, test, type Page } from "@playwright/test";
import { Vector3 } from "three";
import { createPlayScene } from "../src/play3d/scene";
import { stageX, blackRise } from "../src/play3d/keyboard";
import { keyAt } from "../src/world/keys";
import { installFakeMidi } from "./replay";

const HAND = "#hand";
const OPTION = "Pokaż ułożenie rąk";
const VIEWPORTS = {
  landscape: { width: 1280, height: 720 },
  portrait: { width: 600, height: 960 },
} as const;

async function openPlay3d(page: Page): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await page.getByRole("switch", { name: OPTION }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "ready");
}

function keyPoint(
  pitch: number,
  size: { width: number; height: number },
): { x: number; y: number } {
  const play = createPlayScene();
  play.fit(size.width / size.height);
  const top = keyAt(pitch).black ? blackRise : 0;
  const ndc = new Vector3(stageX(pitch), top, top === 0 ? 2 : -1.5).project(
    play.camera,
  );
  return {
    x: ((ndc.x + 1) / 2) * size.width,
    y: ((1 - ndc.y) / 2) * size.height,
  };
}

const noteEvents = (page: Page) =>
  page.evaluate(() =>
    window.__noteEvents.map((e) => `${e.type}:${String(e.note)}`),
  );

for (const [name, size] of Object.entries(VIEWPORTS)) {
  test(`3D play view, ${name}: one full-window scene, no 2D blocks, no keyboard`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize(size);
    await openPlay3d(page);
    await expect(page.locator("#stage")).toBeHidden();
    await expect(page.locator("#keyboard")).toBeHidden();
    const box = await page.locator(`${HAND} canvas`).boundingBox();
    expect(box?.x).toBe(0);
    expect(box?.y).toBe(0);
    expect(box?.width).toBe(size.width);
    expect(box?.height).toBe(size.height);
    await page.waitForTimeout(300);
    const path = testInfo.outputPath(`play3d-${name}.png`);
    await page.screenshot({ path });
    await testInfo.attach(`play3d-${name}.png`, {
      path,
      contentType: "image/png",
    });
  });
}

test("a click on a 3D key plays the note and the key moves down", async ({
  page,
}) => {
  await openPlay3d(page);
  const size = VIEWPORTS.landscape;
  const at = keyPoint(76, size);
  const clip = { x: at.x - 40, y: at.y - 40, width: 80, height: 80 };
  const before = await page.screenshot({ clip });
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await expect.poll(() => noteEvents(page)).toContain("noteOn:76");
  await page.waitForTimeout(200);
  const during = await page.screenshot({ clip });
  expect(during.equals(before)).toBe(false);
  await page.mouse.up();
  await expect.poll(() => noteEvents(page)).toContain("noteOff:76");
});

test("a tap on a black 3D key plays the black note", async ({ page }) => {
  await openPlay3d(page);
  const at = keyPoint(61, VIEWPORTS.landscape);
  await page.mouse.click(at.x, at.y);
  await expect
    .poll(() => noteEvents(page))
    .toEqual(["noteOn:61", "noteOff:61"]);
});

test("a lost WebGL context switches to the 2D play view", async ({ page }) => {
  await openPlay3d(page);
  await page.evaluate(() => {
    const canvas = document.querySelector("#hand canvas");
    if (!(canvas instanceof HTMLCanvasElement)) return;
    const context = canvas.getContext("webgl2");
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  });
  await expect(page.locator(HAND)).toHaveAttribute("data-state", "unavailable");
  await expect(page.locator(HAND)).toBeHidden();
  await expect(page.locator("#stage")).toBeVisible();
});

test("option off: the 2D play view is unchanged", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.locator("#stage")).toBeVisible();
  await expect(page.locator(HAND)).toBeHidden();
});
