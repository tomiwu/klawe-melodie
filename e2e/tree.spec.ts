import { expect, test, type Page } from "@playwright/test";
import { openSettings } from "./settings";
import { songById } from "../test/support/songs";
import { installFakeMidi, replay } from "./replay";

const TREE = "http://192.168.20.12";
const CORS = { "access-control-allow-origin": "*" };
const SPEED = 0.3;

interface TreeLog {
  requests: { method: string; path: string; type: string; body: string }[];
  commands: () => string[];
}

async function mockTree(
  page: Page,
  state: object = { effect: "rainbow" },
): Promise<TreeLog> {
  const requests: TreeLog["requests"] = [];
  await page.route(`${TREE}/**`, async (route) => {
    const request = route.request();
    requests.push({
      method: request.method(),
      path: new URL(request.url()).pathname,
      type: request.headers()["content-type"] ?? "",
      body: request.postData() ?? "",
    });
    await route.fulfill({
      status: 200,
      headers: CORS,
      contentType: "application/json",
      body: JSON.stringify(state),
    });
  });
  return {
    requests,
    commands: () =>
      requests.filter((r) => r.method === "POST").map((r) => r.body),
  };
}

async function openHome(page: Page): Promise<void> {
  await installFakeMidi(page);
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  await openSettings(page);
}

const SWITCH = { name: "Świeć choinką" };
const CHECK = { name: "Sprawdź połączenie" };

async function startCichaNoc(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
}

async function play(page: Page): Promise<void> {
  await startCichaNoc(page);
  await expect(page.getByRole("heading", { name: "Cicha noc" })).toBeVisible();
  await replay(page, "cicha-noc-correct", SPEED);
  await expect(page.getByText("Brawo!")).toBeVisible();
}

function expectedNotes(): string[] {
  const colours: Record<number, string> = {
    64: "fdd835",
    67: "29b6f6",
    69: "3949ab",
    71: "8e24aa",
    72: "e53935",
    74: "fb8c00",
    76: "fdd835",
    77: "43a047",
  };
  const pitches = songById("cicha-noc").notes.map((note) => note.pitch);
  const low = Math.min(...pitches);
  const high = Math.max(...pitches);
  return pitches.map((pitch) => {
    const height = Math.round(((pitch - low) / (high - low)) * 1000) / 1000;
    const colour = colours[pitch] ?? "?";
    return `note ${String(height)} ${colour} 600 0.71`;
  });
}

test("the settings have the section Choinka, off by default", async ({
  page,
}) => {
  await mockTree(page);
  await page.goto("./");
  await openSettings(page);
  await expect(page.getByRole("heading", { name: "Choinka" })).toBeVisible();
  await expect(page.getByRole("switch", SWITCH)).not.toBeChecked();
  await expect(
    page.getByRole("textbox", { name: "Adres choinki" }),
  ).toHaveValue("192.168.20.12");
});

test("the check shows Połączono z choinką, the saved choices stay after a reload", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("switch", SWITCH).check();
  await page.getByRole("button", CHECK).click();
  await expect(page.getByText("Połączono z choinką")).toBeVisible();
  expect(tree.requests).toEqual([
    { method: "GET", path: "/api/state", type: "", body: "" },
  ]);
  await page.reload();
  await openSettings(page);
  await expect(page.getByRole("switch", SWITCH)).toBeChecked();
});

test("the check shows how to allow the local network when the browser blocks it", async ({
  page,
}) => {
  await page.route(`${TREE}/**`, (route) => route.abort("blockedbyclient"));
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("button", CHECK).click();
  await expect(
    page.getByText("Zezwól na dostęp do sieci lokalnej w Chrome"),
  ).toBeVisible();
});

test("an address with another scheme is rejected without a request", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("textbox", { name: "Adres choinki" }).fill("https://x");
  await page.getByRole("button", CHECK).click();
  await expect(page.getByText("Nieprawidłowy adres choinki")).toBeVisible();
  expect(tree.requests).toEqual([]);
});

test("a typed address is used for the check, and the click is not lost", async ({
  page,
}) => {
  const seen: string[] = [];
  await page.route("http://tree.lan:8080/**", async (route) => {
    seen.push(route.request().url());
    await route.fulfill({ status: 200, headers: CORS, body: "{}" });
  });
  await page.goto("./");
  await openSettings(page);
  await page
    .getByRole("textbox", { name: "Adres choinki" })
    .fill("tree.lan:8080");
  await page.getByRole("button", CHECK).click();
  await expect(page.getByText("Połączono z choinką")).toBeVisible();
  expect(seen).toEqual(["http://tree.lan:8080/api/state"]);
});

test("a good play sends the notes, then fireworks, then restores the effect", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await openHome(page);
  await page.getByRole("switch", SWITCH).check();
  await play(page);
  await expect
    .poll(() => tree.commands().includes("effect fireworks"))
    .toBe(true);
  const commands = tree.commands();
  expect(commands.slice(0, 42)).toEqual(expectedNotes());
  expect(commands.slice(42)).toEqual(["effect fireworks"]);
  const reads = tree.requests.filter((r) => r.method === "GET");
  expect(reads).toHaveLength(1);
  const note = tree.requests.find((r) => r.method === "POST");
  expect(note?.type).toBe("text/plain");
  expect(note?.path).toBe("/api/cmd");
  await expect
    .poll(() => tree.commands().at(-1), { timeout: 20_000 })
    .toBe("effect rainbow");
});

test("leaving the done screen early restores the effect at once", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await openHome(page);
  await page.getByRole("switch", SWITCH).check();
  await play(page);
  await expect
    .poll(() => tree.commands().includes("effect fireworks"))
    .toBe(true);
  await page.getByRole("button", { name: "Inna piosenka" }).click();
  await expect
    .poll(() => tree.commands().at(-1), { timeout: 3000 })
    .toBe("effect rainbow");
});

test("a play with many wrong presses sends the notes and no fireworks", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await openHome(page);
  await page.getByRole("switch", SWITCH).check();
  await startCichaNoc(page);
  await page.evaluate(() =>
    window.__midiReplay(
      {
        name: "wrong",
        events: Array.from({ length: 12 }, (_, index) => ({
          t: index * 80,
          data: [0x90, 61, 90],
        })),
      },
      1,
    ),
  );
  await replay(page, "cicha-noc-correct", SPEED);
  await expect(page.getByText("Brawo!")).toBeVisible();
  await page.waitForTimeout(1500);
  expect(tree.commands().filter((c) => c.startsWith("effect"))).toEqual([]);
  expect(tree.commands().filter((c) => c.startsWith("note"))).not.toEqual([]);
});

test("with the switch off the game sends no request to the tree", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await openHome(page);
  await play(page);
  await page.waitForTimeout(1500);
  expect(tree.requests).toEqual([]);
});

test("notes from the computer keyboard and the on-screen keyboard are sent", async ({
  page,
}) => {
  const tree = await mockTree(page);
  await page.goto("./");
  await openSettings(page);
  await page.getByRole("switch", SWITCH).check();
  await page.keyboard.press("Z");
  await expect.poll(() => tree.commands().length).toBe(1);
  await page.locator('#keyboard [data-midi="72"]').click();
  await expect.poll(() => tree.commands().length).toBe(2);
  expect(tree.commands()).toEqual([
    "note 0 e53935 600 0.71",
    "note 0.5 e53935 600 0.71",
  ]);
});

test("a tree that does not answer shows one warning and the game goes on", async ({
  page,
}) => {
  await page.route(`${TREE}/**`, (route) => route.abort("connectionrefused"));
  await openHome(page);
  await page.getByRole("switch", SWITCH).check();
  await play(page);
  await expect(page.getByText("Choinka nie odpowiada")).toHaveCount(1);
});
