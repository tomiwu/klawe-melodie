import { expect, test, type Page } from "@playwright/test";
import { pl } from "../src/i18n/pl";
import { halfAngle, nominal, project } from "../src/world/camera";
import { encodeBinaryPly } from "../src/world/room-ply";

declare global {
  interface Window {
    __roomVisible?: () => boolean;
  }
}

const room = pl.play3d.room;
const SCREENSHOT = "/workspace/kp45-room-3d/variant1-room.png";
const SCREENSHOT_V2 = "/workspace/kp45-room-3d/variant2-room.png";
const SERVER = "http://127.0.0.1:8766";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Expose-Headers": "X-Room-Format",
};
const NETWORK_NOISE = "Failed to load resource";
const FIXTURE = "./?song=cicha-noc&view=cloud&cloud=fixture&still&offline=1";

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

const visible = (page: Page) =>
  page.evaluate(() => window.__roomVisible?.() ?? false);

const mode = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function expectMode(page: Page, active: string): Promise<void> {
  for (const name of [room.off, room.fast, room.world])
    await expect(mode(page, name)).toHaveAttribute(
      "aria-pressed",
      String(name === active),
    );
}

async function installCamera(page: Page): Promise<void> {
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

test("the Polish room controls start switched off", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(FIXTURE);
  await expect(
    page.getByRole("button", { name: room.build, exact: true }),
  ).toBeVisible();
  await expectMode(page, room.off);
  await expect(page.getByText(room.worldNote)).toBeHidden();
  expect(await visible(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("room=fast builds the quick room in the fixture view", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(`${FIXTURE}&room=fast`);
  await expectMode(page, room.fast);
  await expect.poll(() => visible(page)).toBe(true);
  await expect(page.locator("#hand canvas")).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => window.__cloudPoints()))
    .toBeGreaterThan(8000);
  if (process.env["SAVE_ROOM_SCREENSHOT"] === "1")
    await page.screenshot({ path: SCREENSHOT });
  expect(errors).toEqual([]);
});

test("room=fast also builds in the realistic view", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(
    "./?song=cicha-noc&view=realistic&cloud=fixture&room=fast&still&offline=1",
  );
  await expect.poll(() => visible(page)).toBe(true);
  expect(errors).toEqual([]);
});

test("the build button builds the room and the off mode removes it", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(FIXTURE);
  await page.getByRole("button", { name: room.build, exact: true }).click();
  await expectMode(page, room.fast);
  await expect.poll(() => visible(page)).toBe(true);
  await expect(
    page.getByRole("button", { name: room.build, exact: true }),
  ).toBeEnabled();
  await mode(page, room.off).click();
  await expectMode(page, room.off);
  await expect.poll(() => visible(page)).toBe(false);
  expect(errors).toEqual([]);
});

test("room=world reports the offline local server", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(`${FIXTURE}&room=world`);
  await expectMode(page, room.world);
  await expect(page.getByText(room.worldOffline)).toBeVisible();
  expect(room.worldNote).toContain(":8766");
  expect(room.worldOffline).toContain(":8766");
  expect(await visible(page)).toBe(false);
  await page.getByRole("button", { name: room.build, exact: true }).click();
  await expectMode(page, room.world);
  await expect(page.getByText(room.worldOffline)).toBeVisible();
  await mode(page, room.fast).click();
  await expect(page.getByText(room.worldOffline)).toBeHidden();
  expect(errors.filter((text) => !text.includes(NETWORK_NOISE))).toEqual([]);
});

function roomPly(): Buffer {
  const camera = nominal(64, 36);
  const focal = camera.width / (2 * Math.tan(halfAngle(camera)));
  const rows: number[][] = [];
  const add = (x: number, y: number, z: number, color: number[]) => {
    const { x: px, y: py, depth } = project(camera, { x, y, z });
    if (depth <= 0) return;
    const k = depth / focal / 1000;
    rows.push([
      (px - camera.width / 2) * k,
      (py - camera.height / 2) * k,
      depth / 1000,
      ...color,
    ]);
  };
  const span = (from: number, to: number, step: number) =>
    Array.from(
      { length: Math.floor((to - from) / step) + 1 },
      (_, i) => from + i * step,
    );
  for (const x of span(-1100, 1100, 25))
    for (const z of span(-550, 220, 25)) add(x, -82, z, [150, 104, 62]);
  for (const x of span(-1200, 1200, 35))
    for (const y of span(-82, 650, 35)) add(x, y, -750, [96, 102, 118]);
  for (const side of [-1100, 1100])
    for (const z of span(-750, 220, 40))
      for (const y of span(-82, 650, 40)) add(side, y, z, [84, 90, 106]);
  for (const x of span(-380, 380, 40))
    for (const z of span(-130, -10, 20)) add(x, 0, z, [230, 230, 230]);
  for (const y of span(-82, 14, 16)) {
    for (const z of span(-271, 5, 23)) {
      add(-438, y, z, [40, 44, 52]);
      add(438, y, z, [40, 44, 52]);
    }
    for (const x of span(-438, 438, 30)) add(x, y, -271, [40, 44, 52]);
  }
  for (const x of span(-438, 438, 12))
    for (const z of span(-271, 5, 10)) {
      const strip = z >= -170 && z <= -150;
      add(x, 14, z, strip ? [200, 30, 36] : [44, 48, 56]);
    }
  const properties = ["x", "y", "z"]
    .map((name) => ({ name, type: "float" }))
    .concat(["red", "green", "blue"].map((name) => ({ name, type: "uchar" })));
  return Buffer.from(encodeBinaryPly(properties, rows));
}

async function mockRoomServer(
  page: Page,
  ply: Buffer,
  served: readonly string[],
): Promise<void> {
  await page.route(`${SERVER}/**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: CORS });
    if (path === "/health")
      return route.fulfill({
        contentType: "application/json",
        headers: CORS,
        body: JSON.stringify({
          engines: ["sharp", "da3"],
          outpaint: false,
          device: "cpu",
        }),
      });
    if (!served.includes(path))
      return route.fulfill({ status: 503, headers: CORS, body: "{}" });
    return route.fulfill({
      contentType: "application/octet-stream",
      headers: CORS,
      body: ply,
    });
  });
}

test("a mocked local server builds the rich world room", async ({ page }) => {
  const errors = watchErrors(page);
  await mockRoomServer(page, roomPly(), ["/room/sharp"]);
  await page.goto(FIXTURE);
  await mode(page, room.world).click();
  await expectMode(page, room.world);
  await expect(page.getByText(room.worldReady)).toBeVisible();
  await expect.poll(() => visible(page)).toBe(true);
  await mode(page, room.fast).click();
  await expect.poll(() => visible(page)).toBe(true);
  await mode(page, room.world).click();
  const build = page.getByRole("button", { name: room.build, exact: true });
  await build.click();
  await expect(build).toBeEnabled();
  await expect(page.getByText(room.worldReady)).toBeVisible();
  await expect.poll(() => visible(page)).toBe(true);
  if (process.env["SAVE_ROOM_V2_SCREENSHOT"] === "1")
    await page.screenshot({ path: SCREENSHOT_V2 });
  expect(errors).toEqual([]);
});

test("the multi-view flow fuses two shots into a room", async ({ page }) => {
  const errors = watchErrors(page);
  await mockRoomServer(page, roomPly(), ["/room/multiview"]);
  await page.goto(`${FIXTURE}&room=world`);
  const add = (count: number) =>
    page.getByRole("button", { name: room.addShot(count), exact: true });
  const fuse = page.getByRole("button", {
    name: room.buildMultiview,
    exact: true,
  });
  await expect(page.getByText(room.worldMissingEngine)).toBeVisible();
  await expect(fuse).toBeDisabled();
  await add(0).click();
  await expect(add(1)).toBeVisible();
  await expect(fuse).toBeDisabled();
  await add(1).click();
  await expect(add(2)).toBeVisible();
  await fuse.click();
  await expect.poll(() => visible(page)).toBe(true);
  await expect(page.getByText(room.worldReady)).toBeVisible();
  await mode(page, room.fast).click();
  await expect(fuse).toBeHidden();
  expect(errors.filter((text) => !text.includes(NETWORK_NOISE))).toEqual([]);
});

test("a mocked local depth response keeps the local room build clean", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await installCamera(page);
  const inverse = new Float32Array(259 * 147).fill(2);
  await page.route("http://127.0.0.1:8765/depth", (route) =>
    route.fulfill({
      contentType: "application/octet-stream",
      headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(inverse.buffer),
    }),
  );
  await page.goto("./?view=cloud&cloud=local&room=fast&offline=1");
  await expect.poll(() => visible(page)).toBe(true);
  await page.getByRole("button", { name: room.build, exact: true }).click();
  await expect(
    page.getByRole("button", { name: room.build, exact: true }),
  ).toBeEnabled();
  await expect.poll(() => visible(page)).toBe(true);
  expect(
    errors.filter((text) => !text.includes("Failed to load resource")),
  ).toEqual([]);
});
