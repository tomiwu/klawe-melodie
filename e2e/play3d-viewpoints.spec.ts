import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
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
  cloud: pl.play3d.viewpoints.cloud,
  realistic: pl.play3d.viewpoints.realistic,
  matched: pl.play3d.viewpoints.matched,
} as const;
type Name = keyof typeof LABELS;

declare global {
  interface Window {
    __cloudPoints: () => number;
    __generatedPoints: () => number;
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
  await page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  return page.screenshot({ path });
}

async function expectPressed(page: Page, active: Name | null): Promise<void> {
  const options = page
    .locator(TOOLBAR)
    .getByRole("button")
    .and(page.locator('[data-id^="viewpoint-"]'));
  await expect
    .poll(() =>
      options.evaluateAll((items) =>
        items.map((item) => [
          item.textContent,
          item.getAttribute("aria-pressed"),
        ]),
      ),
    )
    .toEqual(
      Object.entries(LABELS).map(([name, label]) => [
        label,
        String(name === active),
      ]),
    );
}

function preview(info: TestInfo, file: string) {
  return join(process.env["VIEWPOINT_SHOTS"] ?? info.outputDir, `${file}.png`);
}

async function cloudPixels(page: Page, png: Buffer) {
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Missing image context");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 200, bitmap.width, 340).data;
    const counts = { hands: 0, keys: 0, left: 0, right: 0, tips: 0 };
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i] ?? 0;
      const g = pixels[i + 1] ?? 0;
      const b = pixels[i + 2] ?? 0;
      if (r > 150 && r - g > 55 && g - b > 24 && b > 45) counts.hands++;
      if (
        Math.abs(r - 171) < 10 &&
        Math.abs(g - 196) < 10 &&
        Math.abs(b - 214) < 10
      )
        counts.keys++;
      if (r === 0 && g === 217 && b === 255) counts.left++;
      if (r === 228 && g === 49 && b === 119) counts.right++;
      if (r === 255 && g === 255 && b === 255) counts.tips++;
    }
    return counts;
  }, png.toString("base64"));
}

for (const name of ["cloud", "realistic"] as const) {
  test(`a song link opens the ${name} preset with both hands`, async ({
    page,
  }) => {
    await page.goto(
      `./?song=cicha-noc&view=${name}&cloud=fixture&still&offline=1`,
    );
    await expectPressed(page, name);
    await expect(page.locator('[data-id="cloud"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator('[data-id="cloud-status"]')).toBeHidden();
    await expect
      .poll(() =>
        page.evaluate(
          () => window.__trackedHands().filter((hand) => hand.visible).length,
        ),
      )
      .toBe(2);
    await expect
      .poll(() => page.evaluate(() => window.__cloudPoints()))
      .toBeGreaterThan(8000);
  });
}

test("a cloud preset without a source shows setup instructions", async ({
  page,
}) => {
  await page.goto("./?view=cloud&offline=1");
  await expectPressed(page, "cloud");
  const status = page.getByText(pl.play3d.cloudStatus.setup);
  await expect(status).toBeVisible();
  await page.getByRole("button", { name: pl.play3d.cloud }).click();
  await expect(status).toBeHidden();
  await button(page, "realistic").click();
  await expect(status).toBeVisible();
});

test("loads the rig only when switching from MANO or cloud to procedural hands", async ({
  page,
}) => {
  const models: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".glb")) models.push(request.url());
  });
  await page.route("http://127.0.0.1:8767/**", (route) => route.abort());
  await page.goto("./?view=realistic&hands=mano&offline=1");
  const ui = pl.play3d;
  const mano = page.getByRole("button", { name: ui.hands.mano });
  const cloud = page.getByRole("button", { name: ui.hands.cloud });
  await expect(mano).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(ui.wilorOffline)).toBeVisible();
  await expect(page.getByText(ui.refining(0, 0, 0))).toBeVisible();
  await cloud.click();
  await expect(cloud).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(ui.wilorOffline)).toBeHidden();
  await expect(page.locator('[data-id="cloud"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await mano.click();
  await expect(page.getByText(ui.wilorOffline)).toBeVisible();
  expect(models).toEqual([]);
  const procedural = page.getByRole("button", { name: ui.hands.procedural });
  await procedural.click();
  await expect(procedural).toHaveAttribute("aria-pressed", "true");
  await expect(mano).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText(ui.wilorOffline)).toBeHidden();
  await expect
    .poll(() => page.evaluate(() => window.__skinOpacity?.().length))
    .toBe(2);
  await cloud.click();
  await expect(procedural).toHaveAttribute("aria-pressed", "false");
  await procedural.click();
  expect(models).toHaveLength(2);
});

for (const mode of ["procedural", "cloud"] as const) {
  test(`selects ${mode} hands from the URL`, async ({ page }) => {
    await page.goto(`./?view=realistic&hands=${mode}&offline=1`);
    await expect(
      page.getByRole("button", { name: pl.play3d.hands[mode] }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => window.__skinOpacity?.().length)).toBe(
      mode === "procedural" ? 2 : 0,
    );
  });
}

test("cloud and realistic presets restore the overlay and fit a narrow screen", async ({
  page,
}, info) => {
  await openReady(page, "&cloud=fixture");
  const toolbar = page.locator(TOOLBAR);
  const overlay = toolbar.getByRole("button", { name: pl.play3d.cloud });
  await expect(toolbar.locator('[data-id="complete"]')).toHaveCount(0);
  for (const name of ["cloud", "realistic"] as const) {
    await overlay.click();
    await expect
      .poll(() => page.evaluate(() => window.__cloudPoints()))
      .toBe(0);
    await button(page, name).click();
    await expectPressed(page, name);
    await expect(overlay).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => page.evaluate(() => window.__cloudPoints()))
      .toBeGreaterThan(8000);
    const png = await shot(page, preview(info, `viewpoint-${name}`));
    const pixels = await cloudPixels(page, png);
    expect(pixels.hands).toBeGreaterThan(8000);
    expect(pixels.keys).toBeGreaterThan(20000);
    if (name === "realistic") {
      expect(pixels.left).toBeGreaterThan(100);
      expect(pixels.right).toBeGreaterThan(100);
      expect(pixels.tips).toBeGreaterThan(100);
    }
  }
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(toolbar).toBeInViewport({ ratio: 1 });
  await button(page, "cloud").click();
  await expectPressed(page, "cloud");
});

test("debug completion changes the cloud without changing the observed count or depth map", async ({
  page,
}, info) => {
  await openReady(page, "&debug=1&cloud=fixture&complete=1&depth=1");
  await page.keyboard.press("Control+Shift+m");
  await expect(page.locator("#monitor")).toBeHidden();
  await button(page, "realistic").click();
  const complete = page
    .locator(TOOLBAR)
    .getByRole("button", { name: pl.play3d.complete });
  const map = page.locator("#hand .depth-map canvas");
  const count = () => page.evaluate(() => window.__generatedPoints());
  await expect(complete).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(pl.play3d.generated)).toBeVisible();
  await expect.poll(count).toBeGreaterThan(0);
  await expect(map).toBeVisible();
  await shot(page, preview(info, "generative-completion"));
  const observed = await page.evaluate(() => window.__cloudPoints());
  const region = { x: 320, y: 250, width: 640, height: 230 };
  const before = await page.screenshot({ clip: region });
  await complete.click();
  await expect(complete).toHaveAttribute("aria-pressed", "false");
  await expect.poll(count).toBe(0);
  await shot(page, preview(info, "generative-off"));
  expect((await page.screenshot({ clip: region })).equals(before)).toBe(false);
  expect(await page.evaluate(() => window.__cloudPoints())).toBe(observed);
  await expect(map).toBeVisible();
  await complete.click();
  await expect.poll(count).toBeGreaterThan(0);
});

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

test("the realistic view shows scan and fit status and toggles the ROI preview without debug", async ({
  page,
}) => {
  await page.goto(
    "./?song=cicha-noc&view=realistic&cloud=fixture&still&offline=1",
  );
  const ui = pl.play3d;
  const pill = page.getByRole("group", { name: ui.handStatus });
  const toggle = page.getByRole("button", { name: ui.depth });
  const preview = page.locator("#hand .depth-map");
  await expect(pill).toBeVisible();
  await expect(pill).toContainText(ui.noDepth);
  await expect(pill).toContainText(ui.estimatedHand);
  await expect(pill).toContainText(ui.scanLocked);
  await pill.getByRole("button", { name: ui.rescan }).click();
  await expect(pill).toContainText(ui.scanning);
  await expect(preview).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(preview.locator("canvas")).toBeVisible();
  await expect(preview).toContainText(ui.depthRegion(62));
  await expect(pill).toContainText(ui.scanLocked);
  await toggle.click();
  await expect(preview).toBeHidden();
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(pill).toBeInViewport({ ratio: 1 });
  await button(page, "top").click();
  await expect(pill).toBeHidden();
  await expect(toggle).toBeHidden();
});

test("adaptive depth outlines the hand region in the realistic view", async ({
  page,
}, info) => {
  const flags = "debug=1&depth=1&view=realistic&offline=1";
  await page.goto(`./?${flags}&song=cicha-noc&cloud=fixture&still`);
  await expectPressed(page, "realistic");
  if (await page.locator("#monitor").isVisible())
    await page.keyboard.press("Control+Shift+m");
  await expect(page.locator("#monitor")).toBeHidden();
  const ui = pl.play3d;
  const controls = page.getByRole("group", { name: ui.depthRefresh });
  await expect(controls.getByText(ui.depthRefresh)).toBeVisible();
  const auto = controls.getByRole("button", { name: ui.refresh.auto });
  const full = controls.getByRole("button", { name: ui.refresh.full });
  const map = page.locator("#hand .depth-map canvas");
  const outline = () =>
    map.evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return 0;
      const { width, height } = canvas;
      const data = ctx.getImageData(0, 0, width, height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 234 && data[i + 1] === 255 && data[i + 2] === 250)
          count++;
      }
      return count;
    });
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  await expect(full).toHaveAttribute("aria-pressed", "false");
  await expect(map).toBeVisible();
  await expect.poll(outline).toBeGreaterThan(500);
  await expect
    .poll(() => page.evaluate(() => window.__cloudPoints()))
    .toBeGreaterThan(8000);
  await shot(page, preview(info, "adaptive-roi"));
  await full.click();
  await expect(full).toHaveAttribute("aria-pressed", "true");
  await expect(auto).toHaveAttribute("aria-pressed", "false");
  await expect.poll(outline).toBe(0);
  await auto.click();
  await expect.poll(outline).toBeGreaterThan(500);
  await page.goto(`./?${flags}&depthRefresh=auto`);
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  await expect.poll(outline).toBeGreaterThan(500);
});

test("debug shows the model map independently of the cloud and both hands", async ({
  page,
}, testInfo) => {
  await openReady(page, "&debug=1&cloud=fixture&depthRefresh=full");
  const toolbar = page.locator(TOOLBAR);
  await expect(
    toolbar.getByRole("button", { name: pl.play3d.refresh.full }),
  ).toHaveAttribute("aria-pressed", "true");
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

async function installCamera(page: Page) {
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
}

test("live mode explains that the keyboard is not registered", async ({
  page,
}, info) => {
  await installCamera(page);
  await page.route("http://127.0.0.1:8765/depth", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(new Float32Array(259 * 147).fill(2).buffer),
    }),
  );
  await page.goto("./?cloud=local&view=realistic&song=cicha-noc");
  await expectPressed(page, "realistic");
  await expect(page.locator("#camera video")).toHaveAttribute(
    "data-frame-ms",
    /\d+/,
    { timeout: 30000 },
  );
  await expect(
    page.getByText(pl.play3d.cloudStatus.unregistered),
  ).toBeInViewport();
  await shot(page, preview(info, "live-status-unregistered"));
  const ui = pl.play3d;
  const pill = page.getByRole("group", { name: ui.handStatus });
  await expect(pill).toContainText(ui.outside);
  await expect(pill).toContainText(ui.noDepth);
  await page.getByRole("button", { name: ui.depth }).click();
  await expect(page.locator("#hand .depth-map")).toContainText(ui.depthLive);
  await expect(pill).toContainText(ui.refresh.full);
  await expect(pill).toContainText(/[1-9]\d* Hz/);
});

test("a failed local request shows the depth server address", async ({
  page,
}) => {
  await installCamera(page);
  await page.route("http://127.0.0.1:8765/depth", (route) => route.abort());
  await page.goto("./?debug=1&cloud=local&view=cloud");
  await expect(page.getByText(pl.play3d.cloudStatus.unavailable)).toBeVisible({
    timeout: 30000,
  });
});

test("debug shows the local float output before the keyboard is registered", async ({
  page,
}) => {
  await installCamera(page);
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
  test.setTimeout(180_000);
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
