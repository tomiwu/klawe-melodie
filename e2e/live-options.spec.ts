import { expect, test } from "@playwright/test";
import { pl } from "../src/i18n/pl";
import { installFakeMidi } from "./replay";

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});

const labels = pl.liveOptions;

async function openStrip(page: import("@playwright/test").Page, url: string) {
  await installFakeMidi(page);
  await page.goto(url);
  await page.getByRole("button", { name: pl.camera.skip, exact: true }).click();
  const strip = page.locator('details[data-id="live-options"]');
  await expect(strip).toBeAttached();
  await expect(strip).not.toHaveAttribute("open", "");
  await strip.locator("summary").click();
  await expect(strip).toHaveAttribute("open", "");
  return strip;
}

test("the live option strip is closed by default and persists every choice", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const strip = await openStrip(
    page,
    "./?hands=procedural&view=matched&latency=fast",
  );
  await expect(strip.getByLabel(labels.depthSource)).toHaveValue("off");
  const names = await strip
    .getByLabel(labels.depthSource)
    .locator("option")
    .allTextContents();
  expect(names).toEqual([
    labels.depthChoices.off,
    labels.depthChoices.local,
    labels.depthChoices.browser,
    labels.depthChoices.wasm,
  ]);
  for (const [key, on] of [
    ["pointCloud", true],
    ["rgbMesh", false],
    ["pointFilter", true],
    ["oneEuro", true],
    ["prediction", true],
  ] as const)
    await expect(
      strip.getByRole("button", { name: labels[key] }),
    ).toHaveAttribute("aria-pressed", String(on));
  await strip.getByRole("button", { name: labels.oneEuro }).click();
  await strip.getByRole("button", { name: labels.prediction }).click();
  await strip.getByRole("button", { name: labels.pointFilter }).click();
  await strip.getByRole("button", { name: labels.pointCloud }).click();
  await strip.getByRole("button", { name: labels.rgbMesh }).click();
  await strip.getByLabel(labels.depthSource).selectOption("local");
  await expect(page).toHaveURL(/depth=local/);
  const query = new URL(page.url()).searchParams;
  expect(query.get("oneEuro")).toBe("0");
  expect(query.get("predict")).toBe("0");
  expect(query.get("filter")).toBe("0");
  expect(query.get("cloud")).toBe("0");
  expect(query.get("mesh")).toBe("1");
  expect(query.get("latency")).toBe("fast");
  const saved = await page.evaluate(() =>
    localStorage.getItem("klawe-melodie.liveOptions"),
  );
  expect(JSON.parse(saved ?? "{}")).toEqual({
    depthSource: "local",
    pointCloud: false,
    rgbMesh: true,
    pointFilter: false,
    oneEuro: false,
    prediction: false,
  });
  expect(requests.filter((url) => /transformers|onnx/i.test(url))).toEqual([]);
});

test("the RGB mesh toggle persists in the URL and local storage", async ({
  page,
}) => {
  const strip = await openStrip(
    page,
    "./?hands=procedural&view=matched&latency=fast",
  );
  const button = strip.getByRole("button", { name: labels.rgbMesh });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/mesh=1/);
  const saved = await page.evaluate(() =>
    localStorage.getItem("klawe-melodie.liveOptions"),
  );
  expect(JSON.parse(saved ?? "{}")).toMatchObject({ rgbMesh: true });
  await button.click();
  await expect(page).toHaveURL(/mesh=0/);
});

test("saved options apply when the URL has no option parameters", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.addInitScript(() => {
    localStorage.setItem(
      "klawe-melodie.liveOptions",
      JSON.stringify({ depthSource: "browser", oneEuro: false }),
    );
  });
  await page.goto("./?hands=procedural&view=matched&latency=fast&oneEuro=1");
  await page.getByRole("button", { name: pl.camera.skip, exact: true }).click();
  const strip = page.locator('details[data-id="live-options"]');
  await strip.locator("summary").click();
  await expect(strip.getByLabel(labels.depthSource)).toHaveValue("browser");
  await expect(
    strip.getByRole("button", { name: labels.oneEuro }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("the strip is available in normal play view", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?hands=procedural&view=matched");
  await page.getByRole("button", { name: pl.camera.skip, exact: true }).click();
  await expect(page.locator('details[data-id="live-options"]')).toBeAttached();
  await expect(
    page.locator('details[data-id="live-options"]'),
  ).not.toHaveAttribute("open", "");
});
