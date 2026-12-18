import { expect, test } from "@playwright/test";
import { openSettings } from "./settings";

const OPTIONS_KEY = "klawe-melodie.options";

test("shows the songs, the three modes, the tempo and the hints", async ({
  page,
}) => {
  await page.goto("./");
  for (const name of ["Wśród nocnej ciszy", "Cicha noc", "Lulajże Jezuniu"]) {
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await openSettings(page);
  await expect(
    page.getByRole("button", { name: "Poczekaj na mnie" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("slider", { name: "Tempo" })).toHaveValue("60");
  await expect(page.getByRole("switch", { name: "Podpowiedzi" })).toBeChecked();
});

test("the buttons are at least 64 px high", async ({ page }) => {
  await page.goto("./");
  await expect(page.locator("#camera")).toBeHidden();
  await openSettings(page);
  for (const name of ["Graj", "Posłuchaj", "Cicha noc"]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.click({ trial: true });
    await expect
      .poll(async () => {
        const box = await button.boundingBox();
        return Math.min(box?.height ?? 0, box?.width ?? 0);
      })
      .toBeGreaterThanOrEqual(64);
  }
});

test("Cicha noc, Znajdź kolor, tempo 50 % -> the play screen shows the title", async ({
  page,
}) => {
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("button", { name: "Znajdź kolor" }).click();
  await page.getByRole("slider", { name: "Tempo" }).fill("50");
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Graj" })).toHaveCount(0);
  await page.getByRole("button", { name: "Wróć" }).click();
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
});

test("the options survive a reload", async ({ page }) => {
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("button", { name: "Posłuchaj" }).click();
  await page.getByRole("slider", { name: "Tempo" }).fill("35");
  await page.getByRole("switch", { name: "Podpowiedzi" }).uncheck();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), OPTIONS_KEY),
  ).toBe(
    '{"mode":"listen","speed":35,"hints":false,"program":0,"handView":true,"fingering":"oneHand","cameraCheck":false,"tree":false,"treeAddress":"192.168.20.12","midiControls":true}',
  );
  await page.reload();
  await openSettings(page);
  await expect(page.getByRole("button", { name: "Posłuchaj" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("slider", { name: "Tempo" })).toHaveValue("35");
  await expect(
    page.getByRole("switch", { name: "Podpowiedzi" }),
  ).not.toBeChecked();
});

test("Ustawienia is collapsed by default and shows its controls when opened", async ({
  page,
}) => {
  await page.goto("./");
  const panel = page.locator('details[data-id="settings"]');
  await expect(panel).toBeVisible();
  await expect(panel).not.toHaveAttribute("open", "");
  await expect(page.getByRole("slider", { name: "Tempo" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Demo" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  await page.getByText("Ustawienia", { exact: true }).click();
  await expect(page.getByRole("slider", { name: "Tempo" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Poczekaj na mnie" }),
  ).toBeVisible();
  await expect(page.getByRole("switch", { name: "Podpowiedzi" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Demo" })).toBeVisible();
  await page.getByRole("switch", { name: "Podpowiedzi" }).uncheck();
  await expect(panel).toHaveAttribute("open", "");
});

test("one tap on a carol card opens the play screen with that carol", async ({
  page,
}) => {
  await page.goto("./");
  await page
    .getByRole("button", { name: "Lulajże Jezuniu", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Lulajże Jezuniu" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Graj" })).toHaveCount(0);
});

const SIX = [
  "Wśród nocnej ciszy",
  "Cicha noc",
  "Lulajże Jezuniu",
  "Dzisiaj w Betlejem",
  "Przybieżeli do Betlejem",
  "Gdy śliczna Panna",
];

test("loads the six songs from public/songs in the menu order", async ({
  page,
}) => {
  const urls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/songs/")) urls.push(request.url());
  });
  await page.goto("./");
  const group = page.locator('[data-id^="song-"]');
  await expect(group).toHaveText(SIX);
  expect(urls).toContain(
    "http://localhost:4173/klawe-melodie/songs/index.json",
  );
  expect(urls).toContain(
    "http://localhost:4173/klawe-melodie/songs/cicha-noc.json",
  );
});

test("a new song file and its id in index.json add a song to the menu", async ({
  page,
}) => {
  const carol = {
    id: "nowa-koleda",
    title: "Nowa kolęda",
    bpm: 90,
    beatsPerBar: 4,
    steps: [
      [60, 1],
      [-1, 1],
      [64, 2],
    ],
  };
  await page.route("**/songs/index.json", async (route) => {
    const response = await route.fetch();
    const ids: string[] = (await response.json()) as string[];
    await route.fulfill({ response, json: [...ids, carol.id] });
  });
  await page.route(`**/songs/${carol.id}.json`, (route) =>
    route.fulfill({ json: carol }),
  );
  await page.goto("./");
  await expect(page.locator('[data-id^="song-"]')).toHaveText([
    ...SIX,
    "Nowa kolęda",
  ]);
});

test("a bad song file is skipped and the other songs stay", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/songs/cicha-noc.json", (route) =>
    route.fulfill({ body: "{ not json" }),
  );
  await page.goto("./");
  await expect(page.locator('[data-id^="song-"]')).toHaveText(
    SIX.filter((title) => title !== "Cicha noc"),
  );
  await expect(page.getByRole("button", { name: "Graj" })).toBeVisible();
  expect(errors.some((text) => text.includes("cicha-noc"))).toBe(true);
});

test("a failed index.json shows a Polish message and a retry button", async ({
  page,
}) => {
  await page.route("**/songs/index.json", (route) => route.abort());
  await page.goto("./");
  await expect(page.locator('[data-id="no-songs"]')).toContainText(
    "Nie udało się wczytać piosenek",
  );
  await expect(
    page.getByRole("button", { name: "Spróbuj jeszcze raz" }),
  ).toBeVisible();
});
