import type { Page } from "@playwright/test";
import type { Recording } from "../src/midi/recording";

// Fake Web MIDI for Playwright. No real device. The fake has one input and
// one output with the same name. The output records every message in
// `window.__midiOut`. `window.__midiReplay` sends a recording to the input.
declare global {
  interface Window {
    __midiOut: number[][];
    // The timestamp argument of each `send`, or null when there was none.
    __midiOutStamps: (number | null)[];
    // Resolves after the last event. `factor` scales the event times
    // (0.1 is ten times faster). The default is 1.
    __midiReplay: (recording: Recording, factor?: number) => Promise<void>;
  }
}

export const DEFAULT_PORT_NAME = "GO:KEYS";

export async function installFakeMidi(
  page: Page,
  name: string = DEFAULT_PORT_NAME,
): Promise<void> {
  await page.addInitScript((portName: string) => {
    window.__midiOut = [];
    window.__midiOutStamps = [];
    const input = {
      id: "in-1",
      name: portName,
      state: "connected",
      onmidimessage: null as ((event: { data: Uint8Array }) => void) | null,
    };
    const output = {
      id: "out-1",
      name: portName,
      state: "connected",
      send: (data: number[], timestamp?: number) => {
        window.__midiOut.push([...data]);
        window.__midiOutStamps.push(timestamp ?? null);
      },
    };
    const access = {
      inputs: new Map([[input.id, input]]),
      outputs: new Map([[output.id, output]]),
      onstatechange: null,
    };
    window.__midiReplay = (recording, factor = 1) =>
      new Promise((resolve) => {
        const last = recording.events.at(-1)?.t ?? 0;
        for (const event of recording.events) {
          setTimeout(() => {
            input.onmidimessage?.({ data: Uint8Array.from(event.data) });
          }, event.t * factor);
        }
        setTimeout(resolve, last * factor);
      });
    Object.defineProperty(Navigator.prototype, "requestMIDIAccess", {
      configurable: true,
      value: () => Promise.resolve(access),
    });
  }, name);
}

export async function removeWebMidi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "requestMIDIAccess", {
      configurable: true,
      value: undefined,
    });
  });
}
