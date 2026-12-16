import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { validateRecording, type Recording } from "../src/midi/recording";

export { installFakeMidi } from "./fake-midi";

export function loadFixture(fixtureName: string): Recording {
  const text = readFileSync(`test/fixtures/midi/${fixtureName}.json`, "utf8");
  const result = validateRecording(JSON.parse(text));
  if (!result.ok) throw new Error(`${fixtureName}: ${result.error}`);
  return result.recording;
}

export async function replay(
  page: Page,
  fixtureName: string,
  factor = 1,
): Promise<void> {
  const recording = loadFixture(fixtureName);
  await page.evaluate(([data, scale]) => window.__midiReplay(data, scale), [
    recording,
    factor,
  ] as const);
}

export async function sentMessages(page: Page): Promise<number[][]> {
  return page.evaluate(() => window.__midiOut);
}
