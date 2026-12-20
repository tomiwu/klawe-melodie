import { expect, test, type Page } from "@playwright/test";
import { pl } from "../src/i18n/pl";

declare global {
  interface Window {
    __roomVisible?: () => boolean;
  }
}

const room = pl.play3d.room;
const SCREENSHOT = "/workspace/kp45-room-3d/variant1-room.png";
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

test("room=world shows the status note about the local server", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.goto(`${FIXTURE}&room=world`);
  await expectMode(page, room.world);
  await expect(page.getByText(room.worldNote)).toBeVisible();
  expect(room.worldNote).toContain(":8766");
  expect(await visible(page)).toBe(false);
  await page.getByRole("button", { name: room.build, exact: true }).click();
  await expectMode(page, room.world);
  await mode(page, room.fast).click();
  await expect(page.getByText(room.worldNote)).toBeHidden();
  expect(errors).toEqual([]);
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
