import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi } from "./replay";
import type { HandFrame } from "../src/camera/types";

declare global {
  interface Window {
    __handFrame: () => HandFrame | null;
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
  await expect
    .poll(() =>
      page.evaluate(() => window.__handFrame()?.hands[0]?.world?.length),
    )
    .toBe(21);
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
