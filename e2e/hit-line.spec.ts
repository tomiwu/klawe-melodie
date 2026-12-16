import { expect, test, type Page } from "@playwright/test";
import { installFakeMidi, loadFixture } from "./replay";

// Issue 30: the bottom edge of a block is on the visible hit line when its
// note sounds (Posłuchaj) or when it waits (Poczekaj na mnie). The test reads
// the canvas pixels. A block moves at most this many pixels in one frame:
// 680 px / 4 s at 100 % speed and 16 ms per frame is 2.7 px.
const FRAME_TOLERANCE_PX = 4;

const SWITCH = { name: "Pokaż klawiaturę na ekranie" };

// Sticker colours of the first note: C5 of "Wśród nocnej ciszy" and G4 of
// "Cicha noc". The lane index is the count of white keys from middle C.
const C5 = { colour: [0xe5, 0x39, 0x35], lane: 7 };
const G4 = { colour: [0x29, 0xb6, 0xf6], lane: 4 };
const WHITE_LANES = 15;

interface Edges {
  // First row of the hit line (white), or -1.
  lineTop: number;
  // One row below the lowest pixel of the block colour, or -1.
  blockBottom: number;
  canvasHeight: number;
}

// Read one pixel column of the lane, left part (away from label and dot).
async function readEdges(
  page: Page,
  note: { colour: number[]; lane: number },
): Promise<Edges> {
  return page.evaluate(
    ([colour, lane, lanes]) => {
      const canvas = document.querySelector<HTMLCanvasElement>("#stage");
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("no canvas");
      const x = Math.round((lane + 0.15) * (canvas.width / lanes));
      const data = context.getImageData(x, 0, 1, canvas.height).data;
      const at = (y: number) => [data[4 * y], data[4 * y + 1], data[4 * y + 2]];
      const near = (y: number, want: number[]) =>
        at(y).every(
          (value, index) => Math.abs((value ?? 0) - (want[index] ?? 0)) < 3,
        );
      let lineTop = -1;
      let blockBottom = -1;
      for (let y = 0; y < canvas.height; y += 1) {
        if (lineTop < 0 && near(y, [255, 255, 255])) lineTop = y;
        // The pad below the line has the same colour: look above the line.
        if (lineTop < 0 && near(y, colour)) blockBottom = y + 1;
      }
      return { lineTop, blockBottom, canvasHeight: canvas.height };
    },
    [note.colour, note.lane, WHITE_LANES] as const,
  );
}

async function openHome(page: Page, keyboard: boolean): Promise<void> {
  await installFakeMidi(page);
  await page.clock.install();
  await page.goto("./");
  await expect(page.getByText("Klawiatura podłączona: GO:KEYS")).toBeVisible();
  const toggle = page.getByRole("switch", SWITCH);
  if (keyboard) await toggle.check();
  else await toggle.uncheck();
}

async function play(page: Page, song: string, mode: string): Promise<void> {
  await page.getByRole("button", { name: song, exact: true }).click();
  await page.getByRole("button", { name: mode, exact: true }).click();
  await page.locator('input[data-id="speed"]').fill("100");
  await page.getByRole("button", { name: "Graj" }).click();
  await expect(page.getByRole("heading", { name: song })).toBeVisible();
}

function expectOnHitLine(edges: Edges): void {
  expect(edges.lineTop).toBeGreaterThan(0);
  expect(edges.blockBottom).toBeGreaterThan(0);
  expect(Math.abs(edges.lineTop - edges.blockBottom)).toBeLessThanOrEqual(
    FRAME_TOLERANCE_PX,
  );
  // The hit line and the whole target row are inside the canvas.
  expect(edges.lineTop).toBeLessThan(edges.canvasHeight);
  expect(edges.canvasHeight - edges.lineTop).toBeGreaterThan(40);
}

// The wall time of the first Note On that the app sent, from its stamp.
async function firstNoteOnStamp(page: Page): Promise<number | null> {
  const stamps = await page.evaluate(() =>
    window.__midiOut.map((data, index) => ({
      on: ((data[0] ?? 0) & 0xf0) === 0x90,
      stamp: window.__midiOutStamps[index] ?? -1,
    })),
  );
  return stamps.find((item) => item.on)?.stamp ?? null;
}

// Run the fake clock in steps of 50 ms until the app has sent a Note On.
async function runUntilFirstNoteOn(page: Page): Promise<number> {
  for (let step = 0; step < 100; step += 1) {
    await page.clock.runFor(50);
    const stamp = await firstNoteOnStamp(page);
    if (stamp !== null) return stamp;
  }
  throw new Error("no Note On after 5 s");
}

for (const keyboard of [false, true]) {
  const label = keyboard ? "with-keyboard" : "no-keyboard";

  test(`Posłuchaj ${label}: at the Note On time the block is on the hit line`, async ({
    page,
  }) => {
    await openHome(page, keyboard);
    await play(page, "Wśród nocnej ciszy", "Posłuchaj");
    // The first Note On is sent 100 ms before it sounds.
    const stamp = await runUntilFirstNoteOn(page);
    const now = await page.evaluate(() => performance.now());
    expect(stamp).toBeGreaterThanOrEqual(now);
    await page.clock.runFor(stamp - now);
    await page.screenshot({
      path: `test-results/hit-line-listen-${label}.png`,
    });
    expectOnHitLine(await readEdges(page, C5));
  });

  test(`Poczekaj na mnie ${label}: the stopped block touches the hit line`, async ({
    page,
  }) => {
    await openHome(page, keyboard);
    await play(page, "Cicha noc", "Poczekaj na mnie");
    await page.clock.runFor(6000);
    await expect(page.locator("#app")).toHaveAttribute("data-note-index", "0");
    await page.screenshot({ path: `test-results/hit-line-wait-${label}.png` });
    expectOnHitLine(await readEdges(page, G4));
  });
}

test("the target row touches the top of the on-screen keyboard", async ({
  page,
}) => {
  await openHome(page, true);
  await play(page, "Cicha noc", "Poczekaj na mnie");
  const boxes = await page.evaluate(() => ({
    stage: document.querySelector("#stage")?.getBoundingClientRect().bottom,
    keyboard: document.querySelector("#keyboard")?.getBoundingClientRect().top,
  }));
  expect(boxes.stage).toBe(boxes.keyboard);
});

test("Poczekaj na mnie: a wrong key flashes the pad of the key red", async ({
  page,
}) => {
  await openHome(page, false);
  await play(page, "Cicha noc", "Poczekaj na mnie");
  await page.clock.runFor(6000);
  // The first key of the recording is C# (61): wrong, the song waits for G.
  const recording = loadFixture("wrong-notes");
  await page.evaluate((data) => {
    void window.__midiReplay(data, 0.2);
  }, recording);
  await page.clock.runFor(17);
  const pixel = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#stage");
    const context = canvas?.getContext("2d");
    if (!canvas || !context) throw new Error("no canvas");
    // The pad of C# is on the lane border, just under the hit line.
    const x = Math.round(canvas.width / 15);
    const y = Math.round(canvas.height * 0.85) + 20;
    return Array.from(context.getImageData(x, y, 1, 1).data);
  });
  expect(pixel[0]).toBeGreaterThan(200);
  expect(pixel[1]).toBeLessThan(60);
  expect(pixel[2]).toBeLessThan(60);
});
