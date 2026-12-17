import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { installFakeMidi } from "./fake-midi";
import { alignment, readSession } from "../src/tracking/session";
import { detector } from "../src/tracking/detection";
import { replay } from "../src/tracking/replay";

test("debug play shows only the two tracked hands", async ({ page }) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1&hands=fixture&still");
  await page.getByRole("button", { name: "Cicha noc", exact: true }).click();
  await page.getByRole("button", { name: "Graj", exact: true }).click();
  await expect(page.locator("#camera .preview")).toBeHidden();
  await page.getByRole("button", { name: "Pomiń", exact: true }).click();
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__trackedHands().filter((p) => p.visible).length,
      ),
    )
    .toBe(2);
  expect(await page.evaluate(() => window.__playHand?.().visible)).toBe(false);
});

test("reopens a marked disagreement at the same note without the camera", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1&hands=fixture&still");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Test na żywo");
  await expect(page.locator("#camera .preview")).toBeHidden();
  await click("Pomiń");
  await expect(page.locator("#monitor article")).toContainText("Krok 1 z 50");
  await expect(page.locator("#monitor article")).toContainText(
    "C4 (środkowe C)",
  );
  await expect(page.locator('#keyboard [data-midi="60"]')).toHaveAttribute(
    "data-target",
    "",
  );
  await expect(page.locator("#monitor article")).toContainText(
    "kciuk prawej ręki",
  );
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect(page.locator("#keyboard [data-target]")).toBeVisible();
  const hand = await page.locator("#hand").boundingBox();
  const keyboard = await page.locator("#keyboard").boundingBox();
  const panel = await page.locator("#monitor").boundingBox();
  if (!hand || !keyboard || !panel) throw new Error("Missing test panel");
  expect(hand.y + hand.height).toBeLessThanOrEqual(keyboard.y);
  expect(keyboard.x + keyboard.width).toBeLessThanOrEqual(panel.x);
  expect(hand.x + hand.width).toBeLessThanOrEqual(panel.x);
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__trackedHands().filter((p) => p.visible).length,
      ),
    )
    .toBe(2);
  const send = (status: number) =>
    page.evaluate(
      (on) =>
        window.__midiReplay({
          name: "tap",
          events: [{ t: 0, data: [on, 65, 95] }],
        }),
      status,
    );
  await send(144);
  await expect(page.locator("#monitor")).toContainText("Korekta mapy #1 · L3");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands()[0]?.finger))
    .toBe(3);
  await send(128);
  await expect(page.locator("#monitor article")).toContainText(
    "Którym palcem zagrałeś?",
  );
  await click("Zaznacz błąd");
  await click("Prawa 2");
  await click("Popraw odpowiedź");
  await click("Prawa 4");
  await click("Następna próba");
  await expect(page.locator("#monitor article")).toContainText("D4");
  await expect(page.locator("#monitor article")).toContainText("Krok 2 z 50");
  await expect(page.locator('#keyboard [data-midi="62"]')).toHaveAttribute(
    "data-target",
    "",
  );
  await click("Zatrzymaj sesję");
  await expect(page.locator("#keyboard [data-target]")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await click("Zapisz sesję");
  const path = await (await download).path();
  const session = readSession(readFileSync(path, "utf8"));
  expect(session.entries.find((e) => e.kind === "midi")?.message).toMatchObject(
    { kind: "noteOn", channel: 1, note: 65, velocity: 95 },
  );
  expect(session.entries).toContainEqual(
    expect.objectContaining({
      kind: "sound",
      source: "bus",
      event: { type: "noteOff", note: 65, velocity: 95 },
    }),
  );
  expect(
    session.entries.some(
      (e) =>
        e.kind === "render" &&
        e.poses?.some((p) => p.visible && p.bones.length === 15),
    ),
  ).toBe(true);
  const onSeq = session.entries.find((e) => e.kind === "midi")?.seq;
  expect(
    session.entries.flatMap((e) =>
      e.kind === "output" && e.value.refinement ? [e.value.refinement] : [],
    ),
  ).toMatchObject([
    { onSeq, side: "L", finger: 3, pitch: 65, targetX: 3.5, count: 1 },
  ]);
  const mark = session.entries.find(
    (e) => e.kind === "mark" && e.text === "Zaznacz błąd",
  );
  expect(mark).toMatchObject({ onSeq });
  expect(
    session.entries.filter((e) => e.kind === "label").at(-1),
  ).toMatchObject({ onSeq, actual: { side: "R", finger: 4 } });
  expect(
    session.entries.some(
      (e) =>
        e.kind === "render" &&
        e.pads.some(
          (p) =>
            p.side === "L" && p.finger === 3 && Math.abs(p.y + 0.28) < 0.02,
        ),
    ),
  ).toBe(true);
  const run = detector(alignment(session));
  const strikes = new Map<number, unknown>();
  replay(
    session,
    (e) => {
      const output = run(e);
      for (const d of output.changes)
        if (d.onSeq === e.seq) strikes.set(d.onSeq, d.chosen);
      expect(session.entries[e.seq]).toMatchObject({
        kind: "output",
        value: output,
      });
    },
    () => undefined,
  ).advance(Infinity);
  expect(strikes.get(onSeq ?? 0)).toEqual({ side: "L", finger: 3 });
  await page.goto("./?debug=1&offline=1");
  await page.locator("#monitor input[type=file]").setInputFiles(path);
  await expect(
    page.getByRole("button", { name: "Zamknij odtwarzanie" }),
  ).toBeVisible();
  await click("Przejdź do błędu");
  await expect(page.locator("#monitor details[open]")).toContainText(
    "Korekta mapy #1 · L3",
  );
  await expect(page.locator("#monitor details[open] summary")).toContainText(
    `#${String(onSeq)} · 65`,
  );
  await expect(page.locator("#monitor details[open] summary")).toContainText(
    "L3 · Odpowiedź: R4",
  );
  await expect(page.locator("#hand")).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.evaluate(() => window.__trackedHands()[0]?.finger))
    .toBe(3);
  expect(await page.evaluate(() => window.__handFrame())).toBeNull();
  await click("Zamknij odtwarzanie");
  await expect(page.locator("#app")).toBeVisible();
  const entries = session.entries
    .filter((e) => e.kind === "output" || e.kind === "render")
    .map((e, i) => ({ ...e, seq: i + 1 }));
  await page.locator("#monitor input[type=file]").setInputFiles({
    name: "output.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...session, entries })),
  });
  await expect(
    page.getByRole("button", { name: "Zamknij odtwarzanie" }),
  ).toBeVisible();
  await click("Odtwórz zapisane pozy");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__trackedHands().filter((h) => h.visible).length,
      ),
    )
    .toBe(2);
  expect(await page.evaluate(() => window.__handFrame())).toBeNull();
});

test("records exit and return times without a note or a predicted label", async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto("./?debug=1&hands=fixture&still");
  await page
    .locator("#monitor fieldset:has(article) select")
    .selectOption({ index: 4 });
  for (const name of [
    "Test na żywo",
    "Pomiń",
    "Zaznacz wyjście",
    "Zaznacz powrót",
    "Zatrzymaj sesję",
  ])
    await page.getByRole("button", { name, exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Zapisz sesję" }).click();
  const session = readSession(
    readFileSync(await (await download).path(), "utf8"),
  );
  const marks = session.entries.filter((e) => e.kind === "mark");
  expect(marks.slice(-2).map((m) => m.text)).toEqual([
    "Zaznacz wyjście · Prawa",
    "Zaznacz powrót · Prawa",
  ]);
  expect(marks[2]?.t).toBeGreaterThan(marks[1]?.t ?? 0);
  expect(
    session.entries.some((e) => e.kind === "label" || e.kind === "midi"),
  ).toBe(false);
});
