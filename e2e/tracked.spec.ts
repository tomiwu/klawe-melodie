import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi } from "./replay";
import type { HandFrame } from "../src/camera/types";
import type { Pose } from "../src/hands3d/retarget";

declare global {
  interface Window {
    __handFrame: () => HandFrame | null;
    __trackedHands: () => Pick<
      Pose,
      "position" | "side" | "finger" | "state" | "visible"
    >[];
  }
}
async function start(page: Page, still = false) {
  await installFakeMidi(page);
  await page.goto(still ? "./?hands=fixture&still" : "./?hands=fixture");
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
}

test("drift after calibration does not stop play", async ({ page }) => {
  await start(page, true);
  await expect(page.locator("#camera")).toContainText("najniższy");
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands().length))
    .toBe(3);
  const nearby = async (status: number) =>
    page.evaluate(
      (on) =>
        window.__midiReplay({
          name: "nearby",
          events: [{ t: 0, data: [on, 65, 90] }],
        }),
      status,
    );
  const left = () => page.evaluate(() => window.__trackedHands()[0]?.finger);
  await nearby(144);
  await expect.poll(left).toBe(3);
  await nearby(128);
  await expect.poll(left).toBeNull();
  const play = async (pitch: number) =>
    page.evaluate(
      (note) =>
        window.__midiReplay({
          name: "drift",
          events: [
            { t: 0, data: [144, note, 90] },
            { t: 5, data: [128, note, 0] },
          ],
        }),
      pitch,
    );
  const prompt = page.locator('[data-id="camera-message"]');
  for (const [pitch, text] of [
    [64, "najwyższy"],
    [77, ""],
  ] as const) {
    await expect
      .poll(async () => {
        await play(pitch);
        return prompt.textContent();
      })
      .toEqual(text ? expect.stringContaining(text) : "");
  }
  await expect
    .poll(async () => {
      await play(71);
      return prompt.textContent();
    })
    .toContain("Sprawdź ustawienie kamery");
  await expect(page.locator("#camera")).toContainText(
    "Sprawdź ustawienie kamery",
  );
  await expect(page.locator("#camera video")).toBeHidden();
  await expect(page.locator("#hand")).toBeVisible();
});

test("synthetic tracking runs without the model or remote requests", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await start(page);
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() =>
      page.evaluate(() => window.__handFrame()?.hands[0]?.world?.length),
    )
    .toBe(21);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__trackedHands().filter((p) => p.visible).length,
      ),
    )
    .toBe(3);
  expect(await page.evaluate(() => window.__trackedHands()[2])).toMatchObject({
    state: "ghost",
    finger: 3,
  });
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands()[1]?.state))
    .toBe("rest");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands()[1]?.state))
    .toBe("tracked");
  await page.screenshot({ path: "astra-out/tracked.png" });
  const send = (status: number) =>
    page.evaluate(
      (on) =>
        window.__midiReplay({
          name: "press",
          events: [{ t: 0, data: [on, 84, 90] }],
        }),
      status,
    );
  const finger = () => page.evaluate(() => window.__trackedHands()[1]?.finger);
  await send(144);
  await expect.poll(finger).toBe(3);
  await send(128);
  await expect.poll(finger).toBeNull();
  expect(
    requests.filter(
      (url) =>
        url.includes("hand_landmarker") ||
        new URL(url).hostname !== "localhost",
    ),
  ).toEqual([]);
  await page.getByRole("button", { name: "Wróć" }).click();
  expect(await page.evaluate(() => window.__handFrame())).toBeNull();
  const teacher = page.getByRole("switch", {
    name: "Pokaż dłonie nauczyciela",
  });
  await expect(teacher).toBeChecked();
  await teacher.uncheck();
  await page.reload();
  await expect(teacher).not.toBeChecked();
  await page.getByRole("button", { name: "Graj" }).click();
  await expect
    .poll(() => page.evaluate(() => window.__handFrame()?.hands.length))
    .toBe(2);
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands().length))
    .toBe(2);
  expect(await page.evaluate(() => window.__playHand?.().visible)).toBe(false);
});
