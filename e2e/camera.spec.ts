import { expect, test, type Page, type Request } from "@playwright/test";
import { openSettings } from "./settings";
import { installFakeMidi } from "./replay";
import { readFileSync } from "node:fs";
declare global {
  interface Window {
    __keyboardDetection: () => { runs: number; ms: number; guidance: string };
    __cameraCalls: number;
  }
}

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
    await openSettings(page);
    await expect(page.getByRole("switch", { name: LABEL })).toHaveCount(0);
    expect(cameraFiles(seen)).toEqual([]);
  });
});

test.describe("with a fake camera", () => {
  test("outlines the keyboard and continues to calibration", async ({
    page,
  }) => {
    await installFakeMidi(page);
    await page.addInitScript(
      (src) => {
        navigator.mediaDevices.getUserMedia = async () => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 320;
          canvas.height = 240;
          const stream = canvas.captureStream();
          canvas.getContext("2d")?.drawImage(image, 0, 0, 320, 240);
          return stream;
        };
      },
      `data:image/jpeg;base64,${readFileSync("test/fixtures/camera/cam-1.jpg").toString("base64")}`,
    );
    await page.goto("./");
    await openSettings(page);
    await page.getByRole("switch", { name: LABEL }).check();
    await page.getByRole("button", { name: "Graj" }).click();
    await expect(page.locator("#camera")).toContainText("Widzę klawiaturę");
    const preview = page.locator("#camera video");
    await expect(preview).toBeVisible();
    await page.getByRole("button", { name: "Ukryj podgląd" }).click();
    await expect(preview).toBeHidden();
    await page.getByRole("button", { name: "Dalej", exact: true }).click();
    await expect(page.locator("#camera")).toContainText("najniższy");
    await expect(preview).toBeHidden();
    await page.getByRole("button", { name: "Pokaż podgląd" }).click();
    await expect(preview).toBeVisible();
    await expect(page.locator("#camera")).not.toHaveClass("setup");
    const runs = () => page.evaluate(() => window.__keyboardDetection().runs);
    await expect.poll(runs).toBeGreaterThan(await runs());
    console.log(
      "Detector worker ms",
      await page.evaluate(() => window.__keyboardDetection().ms),
    );
  });
  test("the finger check is off by default, and tracking off loads no camera", async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await installFakeMidi(page);
    await page.goto("./");
    await openSettings(page);
    const option = page.getByRole("switch", { name: LABEL });
    await expect(option).toBeVisible();
    await expect(option).not.toBeChecked();
    const track = page.getByRole("switch", { name: "Śledź dłonie w 3D" });
    await expect(track).toBeChecked();
    await track.uncheck();
    await page.getByRole("button", { name: "Graj" }).click();
    await expect(page.locator("#camera")).toBeHidden();
    expect(cameraFiles(seen)).toEqual([]);
  });

  test("tracking is on by default and shows Ustaw kamerę at the start of play", async ({
    page,
  }) => {
    await installFakeMidi(page);
    await page.goto("./");
    await page.getByRole("button", { name: "Graj" }).click();
    await expect(page.getByText("Ustaw kamerę", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pomiń", exact: true }).click();
    await expect(page.locator("#camera")).not.toHaveClass("setup");
    await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  });

  test("asks for the lowest key, measures the time per frame, and stops the camera", async ({
    page,
  }) => {
    const seen = watchRequests(page);
    await installFakeMidi(page);
    await page.goto("./");
    await openSettings(page);
    await page.getByRole("switch", { name: LABEL }).check();
    await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
    await expect(page.getByText("Ustaw kamerę", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Pomiń", exact: true }).click();
    await expect(page.locator("#camera")).toContainText(
      "Naciśnij palcem wskazującym najniższy klawisz",
      { timeout: 60_000 },
    );
    const video = page.locator("#camera video");
    await expect(video).toHaveCSS("transform", "matrix(-1, 0, 0, 1, 0, 0)");
    await expect(page.locator("#camera .preview")).toHaveCSS(
      "transform",
      "none",
    );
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

test.describe("recording a test session", () => {
  test("opens from the settings without the debug flag", async ({ page }) => {
    await installFakeMidi(page);
    await page.goto("./");
    await openSettings(page);
    await expect(page.locator("#monitor")).toBeHidden();
    await page.getByRole("button", { name: "Nagrywanie testu" }).click();
    await expect(page.locator("#monitor")).toBeVisible();
    await expect(page.locator("#monitor section")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Nagraj sesję" }),
    ).toBeVisible();
  });

  test("asks for the camera even when no device was listed before", async ({
    page,
  }) => {
    await installFakeMidi(page);
    await page.addInitScript(() => {
      window.__cameraCalls = 0;
      navigator.mediaDevices.enumerateDevices = () => Promise.resolve([]);
      navigator.mediaDevices.getUserMedia = () => {
        window.__cameraCalls++;
        return Promise.reject(new DOMException("no", "NotAllowedError"));
      };
    });
    await page.goto("./");
    await openSettings(page);
    await page.getByRole("button", { name: "Nagrywanie testu" }).click();
    await page.getByRole("button", { name: "Nagraj sesję" }).click();
    await expect
      .poll(() => page.evaluate(() => window.__cameraCalls))
      .toBeGreaterThan(0);
  });
});
