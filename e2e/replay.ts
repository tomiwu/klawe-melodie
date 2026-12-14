import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { validateRecording, type Recording } from "../src/midi/recording";

// Playwright helpers for the recorded-MIDI replay harness (PRD section 8).
export { installFakeMidi } from "./fake-midi";

export function loadFixture(fixtureName: string): Recording {
  const text = readFileSync(`test/fixtures/midi/${fixtureName}.json`, "utf8");
  const result = validateRecording(JSON.parse(text));
  if (!result.ok) throw new Error(`${fixtureName}: ${result.error}`);
  return result.recording;
}

// Send the events of a fixture to the fake input at their times.
// `factor` scales the times (0.1 is ten times faster).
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

// Every message that the app sent to the fake output.
export async function sentMessages(page: Page): Promise<number[][]> {
  return page.evaluate(() => window.__midiOut);
}
