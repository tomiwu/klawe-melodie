import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { pl } from "../src/i18n/pl";
import { SIGNAL_KEYS, type SignalKey } from "../src/signal/input-signals";
import { openSettings } from "./settings";
import { installFakeMidi } from "./replay";

const TOOLBAR = '[role="toolbar"][aria-label="Widok kamery 3D"]';
const SHOT = "/workspace/kp44-input-bench/step1-toggles.png";
const SHOT2 = "/workspace/kp44-input-bench/step2-toggles.png";
const SHOT3 = "/workspace/kp44-input-bench/step3-toggles.png";
const VISION = "http://127.0.0.1:8767/**";
const CORS = { "access-control-allow-origin": "*" };

async function open3d(page: Page, flags: string): Promise<void> {
  await installFakeMidi(page);
  await page.goto(`./?hands=fixture&still&cloud=fixture${flags}`);
  await openSettings(page);
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands().length))
    .toBe(2);
}

async function mockVision(page: Page): Promise<string[]> {
  const paths: string[] = [];
  await page.route(VISION, (route) => {
    paths.push(new URL(route.request().url()).pathname);
    return route.fulfill({
      headers: CORS,
      json: {
        status: "ok",
        mirage: { available: true, backend: "mock", reason: "" },
        wilor: { available: true, backend: "mock", reason: "" },
      },
    });
  });
  return paths;
}

const status = (page: Page, key: SignalKey) =>
  page.locator(`${TOOLBAR} [data-signal-status="${key}"]`);

const signal = (page: Page, key: SignalKey) =>
  page.locator(`${TOOLBAR} [data-signal="${key}"]`);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

test("shows the Polish signal toggles in debug mode and flips each one", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await mockVision(page);
  await open3d(page, "&debug=1");
  for (const key of SIGNAL_KEYS)
    await expect(signal(page, key)).toHaveText(pl.signals.items[key].label);
  const expected = {
    midiPhysics: "true",
    anatomicalSpan: "true",
    bonePerspective: "true",
    scorePrior: "false",
    depthModel: "true",
    handSilhouette: "true",
    fingertipShadow: "true",
    keyShading: "true",
    opticalFlow: "true",
    mirageModel: "false",
    wilorModel: "false",
  } as const;
  for (const key of SIGNAL_KEYS) {
    const button = signal(page, key);
    await expect(button).toHaveAttribute("aria-pressed", expected[key]);
    await button.click();
    await expect(button).toHaveAttribute(
      "aria-pressed",
      expected[key] === "true" ? "false" : "true",
    );
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", expected[key]);
  }
  expect(errors).toEqual([]);
});

test("hides the depth cloud while the depth model is off", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto(
    "./?song=cicha-noc&view=cloud&cloud=fixture&still&offline=1&debug=1&depth=1",
  );
  await expect(signal(page, "depthModel")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => typeof Reflect.get(window, "__cloudPoints")),
    )
    .toBe("function");
  const points = () => page.evaluate(() => window.__cloudPoints());
  await expect.poll(points).toBeGreaterThan(0);
  await signal(page, "depthModel").click();
  await expect.poll(points).toBe(0);
  await signal(page, "depthModel").click();
  await expect.poll(points).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("opens the panel with one click and honours the query flags", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await open3d(page, "&scorePrior=1&midiPhysics=0");
  const toggle = page
    .locator(TOOLBAR)
    .getByRole("button", { name: pl.signals.panel, exact: true });
  await expect(toggle).toBeVisible();
  await expect(signal(page, "scorePrior")).toBeHidden();
  await toggle.click();
  await expect(signal(page, "scorePrior")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(signal(page, "midiPhysics")).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await toggle.click();
  await expect(signal(page, "scorePrior")).toBeHidden();
  expect(errors).toEqual([]);
});

test("saves a screenshot of the open panel on request", async ({ page }) => {
  test.skip(process.env["SAVE_STEP1_SCREENSHOT"] !== "1");
  await open3d(page, "&debug=1&signals=panel");
  await expect(signal(page, "depthModel")).toBeVisible();
  mkdirSync(dirname(SHOT), { recursive: true });
  await page.screenshot({ path: SHOT });
});

test("saves a screenshot of the step two toggles on request", async ({
  page,
}) => {
  test.skip(process.env["SAVE_STEP2_SCREENSHOT"] !== "1");
  await open3d(page, "&debug=1&signals=panel");
  await expect(signal(page, "opticalFlow")).toBeVisible();
  mkdirSync(dirname(SHOT2), { recursive: true });
  await page.screenshot({ path: SHOT2 });
});

test("shows live Polish status badges for the local vision models", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const paths = await mockVision(page);
  await open3d(page, "&debug=1");
  for (const key of ["mirageModel", "wilorModel"] as const) {
    await expect(status(page, key)).toHaveText(pl.signals.status.off);
    await signal(page, key).click();
    await expect(status(page, key)).toHaveText(pl.signals.status.active);
  }
  expect(paths).toEqual(["/health", "/health"]);
  for (const key of ["mirageModel", "wilorModel"] as const) {
    await signal(page, key).click();
    await expect(status(page, key)).toHaveText(pl.signals.status.off);
  }
  expect(paths).toHaveLength(2);
  expect(errors).toEqual([]);
});

test("shows the offline badge when the local vision server is missing", async ({
  page,
}) => {
  const errors = watchErrors(page);
  await page.route(VISION, (route) => route.abort());
  await open3d(page, "&debug=1&mirageModel=1");
  await expect(status(page, "mirageModel")).toHaveText(
    pl.signals.status.offline,
  );
  await expect(status(page, "wilorModel")).toHaveText(pl.signals.status.off);
  expect(errors.filter((e) => !e.includes("ERR_FAILED"))).toEqual([]);
});

test("saves a screenshot of the step three toggles on request", async ({
  page,
}) => {
  test.skip(process.env["SAVE_STEP3_SCREENSHOT"] !== "1");
  await mockVision(page);
  await open3d(page, "&debug=1&signals=panel");
  await signal(page, "mirageModel").click();
  await signal(page, "wilorModel").click();
  await expect(status(page, "mirageModel")).toHaveText(
    pl.signals.status.active,
  );
  await expect(status(page, "wilorModel")).toHaveText(pl.signals.status.active);
  mkdirSync(dirname(SHOT3), { recursive: true });
  await page.screenshot({ path: SHOT3 });
});
