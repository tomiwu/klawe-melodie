import { expect, test, type Page, type Request } from "@playwright/test";
import { installFakeMidi } from "./replay";

const LABEL = "Sprawdzaj palce kamerą";
const FAKE_CAMERA = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
];

function watchRequests(page: Page): Request[] {
  const seen: Request[] = [];
  page.on("request", (request) => seen.push(request));
  return seen;
}

const cameraFiles = (seen: Request[]) =>
  seen.filter((request) => request.url().includes("/camera/"));

test.use({
  launchOptions: { args: FAKE_CAMERA },
  permissions: ["camera"],
});

test.describe("without a camera", () => {
  test("the option is not shown and nothing from the camera loads", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.enumerateDevices = () => Promise.resolve([]);
    });
    const seen = watchRequests(page);
    await page.goto("./");
    await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
    await expect(page.getByRole("switch", { name: LABEL })).toHaveCount(0);
    expect(cameraFiles(seen)).toEqual([]);
  });
});

test.describe("with a fake camera", () => {
  test("the option is off by default and loads nothing until it is on", async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await installFakeMidi(page);
    await page.goto("./");
    const option = page.getByRole("switch", { name: LABEL });
    await expect(option).toBeVisible();
    await expect(option).not.toBeChecked();
    await page.getByRole("button", { name: "Graj" }).click();
    await expect(page.locator("#camera")).toBeHidden();
    expect(cameraFiles(seen)).toEqual([]);
  });

  test("asks for the lowest key, measures the time per frame, and stops the camera", async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await installFakeMidi(page);
    await page.goto("./");
    await page.getByRole("switch", { name: LABEL }).check();
    await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
    await page.getByRole("button", { name: "Graj" }).click();
    await expect(page.locator("#camera")).toContainText(
      "Naciśnij palcem wskazującym najniższy klawisz",
      { timeout: 60_000 },
    );
    const video = page.locator("#camera video");
    await expect(video).toHaveAttribute("data-frame-ms", /^\d+$/);
    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      await page.waitForTimeout(250);
      samples.push(Number(await video.getAttribute("data-frame-ms")));
    }
    const sorted = [...samples].sort((x, y) => x - y);
    console.log(`time per frame, median: ${String(sorted[10])} ms`);
    console.log(`time per frame, samples: ${samples.join(" ")}`);
    const files = cameraFiles(seen).map((request) => request.url());
    expect(files.some((url) => url.endsWith("hand_landmarker.task"))).toBe(
      true,
    );
    expect(
      seen.every((request) => new URL(request.url()).hostname === "localhost"),
    ).toBe(true);
    await page.getByRole("button", { name: "Wróć" }).click();
    await expect(page.locator("#camera")).toBeHidden();
    const live = await video.evaluate(
      (element) => (element as HTMLVideoElement).srcObject,
    );
    expect(live).toBeNull();
  });
});
