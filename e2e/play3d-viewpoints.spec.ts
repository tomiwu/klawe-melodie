import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { KEYBOARD_BACK_Z } from "../src/play3d/camera";
import { depthPixels } from "../src/play3d/depth-map";
import { pl } from "../src/i18n/pl";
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
    __playKeyAngle: (pitch: number) => number | undefined;
  }
}

async function openReady(page: Page, flags = ""): Promise<void> {
  await installFakeMidi(page);
  await page.goto(`./?hands=fixture&still${flags}`);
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

test("review shows and releases an unassigned MIDI key without render frames", async ({
  page,
}) => {
  await page.goto("./?debug=1&offline=1");
  const session = {
    version: 2,
    build: "test",
    model: "fixture",
    mirrored: true,
    imageSize: [320, 240],
    offsetMs: 0,
    controls: { threshold: 1, latency: 2 },
    entries: [90, 0].map((velocity, i) => ({
      kind: "midi",
      receivedMs: i * 20,
      seq: i + 1,
      event: { t: i * 20, data: [144, 64, velocity] },
    })),
  };
  await page.locator("#monitor input[type=file]").setInputFiles({
    name: "keys.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(session)),
  });
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  const angle = () => page.evaluate(() => window.__playKeyAngle(64));
  await expect.poll(angle).toBeGreaterThan(0);
  await page
    .getByRole("button", { name: pl.tracking.step, exact: true })
    .click();
  await expect.poll(angle).toBe(0);
});

test("the point layer shares the view with both hands and can be hidden", async ({
  page,
}, testInfo) => {
  await openReady(page, "&cloud=fixture&depth=1");
  await expect(page.getByRole("button", { name: pl.play3d.depth })).toHaveCount(
    0,
  );
  await expect(page.locator("#hand .depth-map")).toHaveCount(0);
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

test("debug shows the model map independently of the cloud and both hands", async ({
  page,
}, testInfo) => {
  await openReady(page, "&debug=1&cloud=fixture");
  const toolbar = page.locator(TOOLBAR);
  const depth = toolbar.getByRole("button", { name: pl.play3d.depth });
  const cloud = toolbar.getByRole("button", { name: pl.play3d.cloud });
  const map = page.locator("#hand .depth-map canvas");
  const count = () => page.evaluate(() => window.__cloudPoints());
  await expect(depth).toBeVisible();
  await expect(cloud).toBeVisible();
  await expect(depth).toHaveAttribute("aria-pressed", "false");
  await expect(map).toBeHidden();
  await expect.poll(count).toBeGreaterThan(8000);
  await button(page, "player").click();
  await depth.click();
  await expect(depth).toHaveAttribute("aria-pressed", "true");
  await expect(map).toBeVisible();
  const pixels = await map.evaluate(
    (canvas: HTMLCanvasElement) =>
      canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height)
        .data,
  );
  const inverse = readFileSync("src/play3d/depth-fixture.bin");
  expect(pixels).toEqual(depthPixels({ width: 259, height: 147, inverse }));
  await expect.poll(count).toBeGreaterThan(8000);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__trackedHands().filter((hand) => hand.visible).length,
      ),
    )
    .toBe(2);
  await shot(page, testInfo.outputPath("hands-depth-points.png"));
  await cloud.click();
  await expect.poll(count).toBe(0);
  await expect(map).toBeVisible();
  await depth.click();
  await expect(map).toBeHidden();
  await expect.poll(count).toBe(0);
  await depth.click();
  await expect(map).toBeVisible();
  await expect.poll(count).toBe(0);
});

test("debug can open the fixture map directly without enabling points", async ({
  page,
}) => {
  await openReady(page, "&debug=1&depth=1");
  await expect(page.locator("#hand .depth-map canvas")).toBeVisible();
  await expect(
    page.getByRole("button", { name: pl.play3d.depth }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: pl.play3d.cloud }),
  ).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => window.__cloudPoints())).toBe(0);
});

test("debug shows the local float output before the keyboard is registered", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.enumerateDevices = () =>
      Promise.resolve([{ kind: "videoinput" } as MediaDeviceInfo]);
    navigator.mediaDevices.getUserMedia = () => {
      const canvas = document.createElement("canvas");
      const stream = canvas.captureStream();
      const context = canvas.getContext("2d");
      const timer = setInterval(() => {
        if (stream.active) context?.fillRect(0, 0, 1, 1);
        else clearInterval(timer);
      }, 100);
      return Promise.resolve(stream);
    };
  });
  const inverse = new Float32Array(259 * 147).fill(2);
  inverse[0] = 0.25;
  inverse[1] = 3.5;
  await page.route("http://127.0.0.1:8765/depth", async (route) => {
    await route.fulfill({
      contentType: "application/octet-stream",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(inverse.buffer),
    });
  });
  await page.goto("./?debug=1&cloud=local&depth=1");
  await page
    .getByRole("button", { name: pl.tracking.start, exact: true })
    .click();
  const map = page.locator("#hand .depth-map canvas");
  await expect(map).toBeVisible({ timeout: 30000 });
  await expect(page.locator("#hand .depth-map")).toContainText(
    pl.play3d.depthLive,
  );
  expect(await page.evaluate(() => window.__cloudPoints())).toBe(0);
  await page.getByRole("button", { name: pl.play3d.cloud }).click();
  const pixels = await map.evaluate(
    (canvas: HTMLCanvasElement) =>
      canvas.getContext("2d")?.getImageData(0, 0, 2, 1).data,
  );
  expect(pixels).toEqual(
    new Uint8ClampedArray([68, 1, 84, 255, 253, 231, 37, 255]),
  );
  await page.getByRole("button", { name: pl.play3d.depth }).click();
  await expect(map).toBeHidden();
  await page
    .getByRole("button", { name: pl.tracking.stop, exact: true })
    .click();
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
