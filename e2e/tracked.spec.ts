import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi } from "./replay";
import type { HandFrame } from "../src/camera/types";
import type { Pose } from "../src/hands3d/retarget";

declare global {
  interface Window {
    __handFrame: () => HandFrame | null;
    __trackedHands: () => Pose[];
  }
}
async function start(page: Page) {
  await installFakeMidi(page);
  await page.goto("./?hands=fixture");
  await page.getByRole("switch", { name: "Pokaż ułożenie rąk" }).check();
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj" }).click();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
}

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
    .toBe(2);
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
});
