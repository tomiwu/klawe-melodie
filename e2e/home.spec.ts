import { expect, test } from "@playwright/test";

const OPTIONS_KEY = "klawe-melodie.options";

test("shows the songs, the three modes, the tempo and the hints", async ({
  page,
}) => {
  await page.goto("./");
  for (const name of ["Wśród nocnej ciszy", "Cicha noc", "Lulajże Jezuniu"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await expect(
    page.getByRole("button", { name: "Poczekaj na mnie" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("slider", { name: "Tempo" })).toHaveValue("60");
  await expect(page.getByRole("switch", { name: "Podpowiedzi" })).toBeChecked();
});

test("the buttons are at least 64 px high", async ({ page }) => {
  await page.goto("./");
  for (const name of ["Graj", "Posłuchaj", "Cicha noc"]) {
    const box = await page
      .getByRole("button", { name, exact: true })
      .boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(64);
    expect(box?.width).toBeGreaterThanOrEqual(64);
  }
});

test("Cicha noc, Znajdź kolor, tempo 50 % -> the play screen shows the title", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Znajdź kolor" }).click();
  await page.getByRole("slider", { name: "Tempo" }).fill("50");
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Graj" })).toHaveCount(0);
  await page.getByRole("button", { name: "Wróć" }).click();
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
});

test("the options survive a reload", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: "Posłuchaj" }).click();
  await page.getByRole("slider", { name: "Tempo" }).fill("35");
  await page.getByRole("switch", { name: "Podpowiedzi" }).uncheck();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), OPTIONS_KEY),
  ).toBe('{"mode":"listen","speed":35,"hints":false,"program":0}');
  await page.reload();
  await expect(page.getByRole("button", { name: "Posłuchaj" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("slider", { name: "Tempo" })).toHaveValue("35");
  await expect(
    page.getByRole("switch", { name: "Podpowiedzi" }),
  ).not.toBeChecked();
});
