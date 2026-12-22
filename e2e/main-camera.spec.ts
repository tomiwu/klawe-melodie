import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi } from "./fake-midi";

const FACETIME = "FaceTime HD Camera";
const IPHONE = "iPhone (Tomasz) Camera";
const USB = "HD Pro Webcam C920";
const SAVED = "klawe-melodie.mainCamera";
const OFFSET = "klawe-melodie.tagOffset";
const GAME = "./?view=realistic&hands=cloud&debug=1&song=cicha-noc";

interface FakeCameras {
  granted: boolean;
  devices: { deviceId: string; label: string }[];
  calls: MediaTrackConstraints[];
  live: () => string[];
  strict: string;
}

declare global {
  interface Window {
    __cameras: FakeCameras;
  }
}

async function installCameras(page: Page, granted = true) {
  await installFakeMidi(page);
  await page.route("http://127.0.0.1:*/**", (route) => route.abort());
  await page.addInitScript(
    ({ labels, granted }) => {
      const open: { id: string; stream: MediaStream }[] = [];
      const fake: FakeCameras = {
        granted,
        devices: labels.map((label, i) => ({
          deviceId: `cam-${String(i)}`,
          label,
        })),
        calls: [],
        live: () => open.filter((o) => o.stream.active).map((o) => o.id),
        strict: "",
      };
      window.__cameras = fake;
      const media = navigator.mediaDevices;
      media.enumerateDevices = () =>
        Promise.resolve(
          fake.devices.map((d) => ({
            kind: "videoinput" as const,
            groupId: "",
            deviceId: fake.granted ? d.deviceId : "",
            label: fake.granted ? d.label : "",
            toJSON: () => ({}),
          })),
        );
      media.getUserMedia = (constraints) => {
        const asked = constraints?.video;
        const video = typeof asked === "object" ? asked : {};
        fake.calls.push(video);
        fake.granted = true;
        const exact = (
          video.deviceId as ConstrainDOMStringParameters | undefined
        )?.exact;
        const id = typeof exact === "string" ? exact : "cam-0";
        const device = fake.devices.find((d) => d.deviceId === id);
        if (!device || (fake.strict === id && video.width))
          return Promise.reject(new DOMException("x", "OverconstrainedError"));
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const context = canvas.getContext("2d");
        const stream = canvas.captureStream();
        const timer = setInterval(() => {
          if (!stream.active) {
            clearInterval(timer);
            return;
          }
          if (!context) return;
          context.fillStyle = "#24415c";
          context.fillRect(0, 0, 640, 360);
          context.fillStyle = "white";
          context.fillText(device.label, 20, 40);
        }, 100);
        for (const track of stream.getVideoTracks())
          track.getSettings = () => ({ deviceId: id });
        open.push({ id, stream });
        return Promise.resolve(stream);
      };
    },
    { labels: [FACETIME, IPHONE, USB], granted },
  );
}

const picker = (page: Page) => page.getByTestId("main-camera-select");
const chosen = (page: Page) => picker(page).locator("option:checked");
const live = (page: Page) => page.evaluate(() => window.__cameras.live());
const saved = (page: Page, key: string) =>
  page.evaluate((k) => localStorage.getItem(k), key);
const streaming = (page: Page) =>
  expect(page.locator("#camera video")).toHaveAttribute(
    "data-frame-ms",
    /\d+/,
    { timeout: 30_000 },
  );

test("lists the cameras on the home screen and keeps the choice", async ({
  page,
}) => {
  await installCameras(page);
  await page.goto("./");
  await expect(picker(page)).toBeInViewport();
  await expect(page.getByLabel("Kamera", { exact: true })).toBeVisible();
  await expect(picker(page).locator("option")).toHaveText([
    FACETIME,
    IPHONE,
    USB,
  ]);
  await expect(chosen(page)).toHaveText(USB);
  if (process.env["PICKER_SHOT"])
    await page.screenshot({ path: process.env["PICKER_SHOT"] });
  await picker(page).selectOption({ label: FACETIME });
  await page.reload();
  await expect(chosen(page)).toHaveText(FACETIME);
  expect(await live(page)).toEqual([]);
});

test("switches the live stream without a reload and clears the pose", async ({
  page,
}) => {
  await installCameras(page);
  await page.goto(GAME);
  await streaming(page);
  await expect(picker(page)).toBeInViewport();
  await expect(chosen(page)).toHaveText(USB);
  expect(await live(page)).toEqual(["cam-2"]);
  await page.evaluate((key) => {
    localStorage.setItem(key, '{"dx":2,"dy":1,"dz":0,"yaw":0}');
    window.__cameras.strict = "cam-0";
    window.__cameras.calls = [];
  }, OFFSET);
  await picker(page).selectOption({ label: FACETIME });
  await expect.poll(() => live(page)).toEqual(["cam-0"]);
  expect(await saved(page, OFFSET)).toBeNull();
  expect(await page.evaluate(() => window.__cameras.calls)).toEqual([
    {
      deviceId: { exact: "cam-0" },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    { deviceId: { exact: "cam-0" } },
  ]);
  await expect(chosen(page)).toHaveText(FACETIME);
  await expect
    .poll(() =>
      page
        .locator("#camera video")
        .evaluate((v: HTMLVideoElement) => v.srcObject !== null && !v.paused),
    )
    .toBe(true);
  const second = page.locator('[data-id="secondary-camera"] option');
  await expect(second).toHaveText(["Brak", IPHONE, USB]);
  await page.reload();
  await expect.poll(() => live(page)).toEqual(["cam-0"]);
  await expect(chosen(page)).toHaveText(FACETIME);
});

test("uses an available camera when the saved camera is absent", async ({
  page,
}) => {
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await installCameras(page);
  await page.addInitScript((key) => {
    localStorage.setItem(key, "unplugged");
  }, SAVED);
  await page.goto(GAME);
  await streaming(page);
  expect(await live(page)).toEqual(["cam-2"]);
  await expect(chosen(page)).toHaveText(USB);
  expect(await saved(page, SAVED)).toBe("unplugged");
  expect(errors).toEqual([]);
});

test("reads the labels after permission and after a device change", async ({
  page,
}) => {
  await installCameras(page, false);
  await page.goto(GAME);
  await streaming(page);
  await expect(chosen(page)).toHaveText(USB);
  expect(await live(page)).toEqual(["cam-2"]);
  await page.evaluate(() => {
    window.__cameras.devices.push({ deviceId: "cam-3", label: "New USB" });
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  });
  await expect(picker(page).locator("option")).toHaveCount(4);
});

test("locks the camera during a recording", async ({ page }) => {
  await installCameras(page);
  await page.goto("./?debug=1");
  await page.getByRole("button", { name: "Nagraj sesję", exact: true }).click();
  await expect(picker(page)).toBeDisabled();
  await page
    .getByRole("button", { name: "Zatrzymaj sesję", exact: true })
    .click();
  await expect(picker(page)).toBeEnabled();
  await expect(picker(page)).toBeInViewport();
});
