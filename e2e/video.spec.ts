import { mkdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openSettings } from "./settings";
import { readSession } from "../src/tracking/session";
import { installFakeMidi } from "./fake-midi";

test("both recording modes export data without a camera", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1&hands=fixture&still");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  for (const mode of ["Nagraj sesję", "Test na żywo"]) {
    await button(mode).click();
    await expect(page.locator("#monitor")).toContainText("Wideo niedostępne");
    await expect
      .poll(() => page.evaluate(() => window.__handFrame()?.hands.length))
      .toBe(2);
    await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
    await expect
      .poll(() =>
        page.evaluate(() => window.__trackedHands().map((p) => p.finger)),
      )
      .toEqual([null, null]);
    if (mode === "Nagraj sesję") {
      await page.evaluate(() =>
        window.__midiReplay({
          name: "held key",
          events: [{ t: 0, data: [144, 65, 95] }],
        }),
      );
      await expect
        .poll(() => page.evaluate(() => window.__trackedHands()[0]?.finger))
        .toBe(3);
    }
    await button("Zatrzymaj sesję").click();
    expect(await page.evaluate(() => window.__trackedHands())).toEqual([]);
    expect(await page.evaluate(() => window.__handFrame())).toBeNull();
    await expect(button("Zapisz wideo")).toBeHidden();
    const download = page.waitForEvent("download");
    await button("Zapisz sesję").click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(
      /^hand-session-\d{8}-\d{6}\.json$/,
    );
    const session = readSession(readFileSync(await file.path(), "utf8"));
    expect(session.videoStartMs).toBeUndefined();
    expect(session.entries.some((e) => e.kind === "camera")).toBe(true);
  }
});

test.use({
  permissions: ["camera"],
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
for (const mode of ["Nagraj sesję", "Test na żywo"]) {
  test(`${mode}: save matching video and JSON and open both files offline`, async ({
    page,
  }) => {
    await installFakeMidi(page);
    await page.goto("./?debug=1");
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await openSettings(page);
    await expect(
      page.getByRole("switch", { name: "Sprawdzaj palce kamerą" }),
    ).toBeVisible();
    await click(mode);
    await expect(page.locator("#monitor")).toContainText("Nagrywam wideo");
    await expect
      .poll(() => page.evaluate(() => window.__handFrame() !== null))
      .toBe(true);
    if (mode === "Test na żywo") {
      await click("Pomiń");
      await expect(page.locator("#monitor article")).toContainText(
        "Kalibracja · Krok 1 z 3",
      );
    } else await expect(page.locator("#camera.setup")).toHaveCount(0);
    await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
    await expect
      .poll(() => page.evaluate(() => window.__trackedHands().length))
      .toBe(2);
    await page.evaluate(() =>
      window.__midiReplay({
        name: "middle C",
        events: [
          { t: 0, data: [144, 60, 93] },
          { t: 50, data: [128, 60, 0] },
        ],
      }),
    );
    if (mode === "Test na żywo")
      await expect(page.locator("#monitor article")).toContainText(
        "Brak świeżej klatki",
      );
    await click("Zatrzymaj sesję");
    expect(await page.evaluate(() => window.__handFrame())).toBeNull();
    const save = async (name: string) => {
      const download = page.waitForEvent("download");
      await click(name);
      return download;
    };
    const json = await save("Zapisz sesję");
    expect(json.suggestedFilename()).toMatch(
      /^hand-session-\d{8}-\d{6}\.json$/,
    );
    const movie = await save("Zapisz wideo");
    expect(movie.suggestedFilename()).toBe(
      json.suggestedFilename().replace(".json", ".webm"),
    );
    const session = readSession(readFileSync(await json.path(), "utf8"));
    expect(session.version).toBe(2);
    expect(session.videoMimeType).toBe("video/webm;codecs=vp8");
    expect(session.videoStartMs).toBeGreaterThanOrEqual(
      session.sessionStartMs ?? Infinity,
    );
    expect(session.videoFirstDataMs).toBeGreaterThanOrEqual(
      session.videoStartMs ?? Infinity,
    );
    expect(session.videoStopMs).toBeGreaterThan(
      session.videoStartMs ?? Infinity,
    );
    expect(session.entries.find((e) => e.kind === "videoFrame")).toMatchObject({
      t: expect.any(Number),
      mediaTime: expect.any(Number),
      presentationMs: expect.any(Number),
      presentedFrames: expect.any(Number),
    });
    expect(
      session.entries.find((e) => e.kind === "camera" && e.raw?.worldLandmarks),
    ).toMatchObject({
      raw: { landmarks: [], worldLandmarks: [], handedness: [] },
      frame: { atMs: expect.any(Number) },
      inferenceMs: expect.any(Number),
    });
    expect(session.entries.find((e) => e.kind === "midi")).toMatchObject({
      message: { kind: "noteOn", channel: 1, note: 60, velocity: 93 },
      event: { data: [144, 60, 93] },
    });
    expect(
      session.entries.find((e) => e.kind === "sound" && e.source === "bus"),
    ).toMatchObject({
      event: { type: "noteOn", note: 60, velocity: 93 },
    });
    const output = session.entries.findLast((e) => e.kind === "output")?.value;
    expect(output).toMatchObject({
      calibration: null,
      nextAnchor: 60,
      hands: [],
    });
    expect(output?.transform?.map((row) => row.length)).toEqual([3, 3, 3]);
    expect(
      session.entries.some(
        (e) => e.kind === "render" && e.poses?.length === 2 && !e.pads.length,
      ),
    ).toBe(true);
    await page.goto("./?debug=1&offline=1");
    await page
      .locator("#monitor input[type=file]")
      .setInputFiles(await json.path());
    await expect(
      page.getByRole("button", { name: "Zamknij odtwarzanie" }),
    ).toBeVisible();
    const pick = page.waitForEvent("filechooser");
    await click("Wczytaj wideo");
    await (await pick).setFiles(await movie.path());
    const video = page.locator("#monitor video");
    await expect(video).toBeVisible();
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.videoWidth))
      .toBeGreaterThan(0);
    await click("Odtwórz");
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
  });
}

const SHOTS = "/workspace/kp35/screenshots";
const SECOND_CAMERA = "mock-second-camera";

test("live sync status and a second camera are saved with the session", async ({
  page,
}) => {
  mkdirSync(SHOTS, { recursive: true });
  await installFakeMidi(page);
  await page.addInitScript((id: string) => {
    const media = navigator.mediaDevices;
    const list = media.enumerateDevices.bind(media);
    const open = media.getUserMedia.bind(media);
    media.enumerateDevices = async () => [
      ...(await list()),
      {
        deviceId: id,
        groupId: "mock",
        kind: "videoinput",
        label: "Mock second camera",
        toJSON: () => ({}),
      },
    ];
    media.getUserMedia = (constraints) => {
      const video = constraints?.video;
      const exact =
        typeof video === "object" && typeof video.deviceId === "object"
          ? (video.deviceId as ConstrainDOMStringParameters).exact
          : undefined;
      if (exact !== id) return open(constraints);
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 240;
      const context = canvas.getContext("2d");
      let tick = 0;
      setInterval(() => {
        context?.clearRect(0, 0, 320, 240);
        context?.fillRect((tick++ * 7) % 300, 100, 20, 20);
      }, 33);
      return Promise.resolve(canvas.captureStream(30));
    };
  }, SECOND_CAMERA);
  await page.goto("./?debug=1");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const status = page.locator('output[data-id="sync-status"]');
  const panel = page.locator("section", { has: status });
  const second = page.getByRole("combobox", { name: "Druga kamera" });
  await expect(second.locator("option").first()).toHaveText("Brak");
  await expect(second).toHaveValue("");
  await second.selectOption(SECOND_CAMERA);
  await click("Nagraj sesję");
  await expect(page.locator("#monitor")).toContainText("Nagrywam wideo");
  await expect(status).toContainText("Uderzenia C4: 0/3");
  const strike = (t: number) => [
    { t, data: [144, 60, 93] },
    { t: t + 20, data: [128, 60, 0] },
  ];
  await page.evaluate(
    (events) => window.__midiReplay({ name: "three C4 strikes", events }),
    [...strike(0), ...strike(100), ...strike(200)],
  );
  await expect(status).toContainText("Uderzenia C4: 3/3");
  await expect(status).toContainText(
    "Znaczniki C4 zapisane – synchronizacja niezweryfikowana",
  );
  await expect(status).toContainText("Opóźnienie startu kamery");
  await expect(status).toContainText(
    "Błąd synchronizacji: niezmierzony (analiza offline)",
  );
  await expect
    .poll(() => page.evaluate(() => document.body.dataset["sessionRecording"]))
    .toBe("true");
  await expect(status).toContainText(/Kamera: \d/);
  await panel.screenshot({
    path: `${SHOTS}/recording-panel-sync-unverified.png`,
  });
  await click("Zatrzymaj sesję");
  const buttons = ["Zapisz sesję", "Zapisz wideo", "Zapisz wideo 2"];
  for (const name of buttons)
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  await panel.screenshot({
    path: `${SHOTS}/recording-panel-saved-unverified.png`,
  });
  const save = async (name: string) => {
    const download = page.waitForEvent("download");
    await click(name);
    return download;
  };
  const json = await save("Zapisz sesję");
  const movie = await save("Zapisz wideo 2");
  expect(movie.suggestedFilename()).toBe(
    json.suggestedFilename().replace(".json", "-cam2.webm"),
  );
  const session = readSession(readFileSync(await json.path(), "utf8"));
  expect(session.syncSummary).toMatchObject({
    c4Strikes: 3,
    status: "markers_recorded",
    syncErrorMs: null,
    alignmentMeasured: false,
    secondaryVideoStartOffsetMs: expect.any(Number),
  });
  expect(session.syncSummary?.c4TimesMs).toHaveLength(3);
  expect(session.secondaryCameraLabel).toBe("Mock second camera");
  expect(session.secondaryVideoMimeType).toBe("video/webm;codecs=vp8");
  expect(session.secondaryVideoStartMs).toBeGreaterThanOrEqual(
    session.sessionStartMs ?? Infinity,
  );
  expect(session.secondaryVideoFirstDataMs).toBeGreaterThanOrEqual(
    session.secondaryVideoStartMs ?? Infinity,
  );
  expect(session.secondaryVideoStopMs).toBeGreaterThan(
    session.secondaryVideoStartMs ?? Infinity,
  );
  expect(
    session.entries.find((e) => e.kind === "secondaryVideoFrame"),
  ).toMatchObject({
    t: expect.any(Number),
    mediaTime: expect.any(Number),
    presentationMs: expect.any(Number),
    presentedFrames: expect.any(Number),
  });
});
