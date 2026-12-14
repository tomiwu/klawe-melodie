import type { Page } from "@playwright/test";

// Fake Web MIDI for Playwright. No real device. The fake output records every
// message in `window.__midiOut`.
declare global {
  interface Window {
    __midiOut: number[][];
  }
}

export async function installFakeMidi(page: Page, name: string): Promise<void> {
  await page.addInitScript((portName: string) => {
    window.__midiOut = [];
    const input = {
      id: "in-1",
      name: portName,
      state: "connected",
      onmidimessage: null,
    };
    const output = {
      id: "out-1",
      name: portName,
      state: "connected",
      send: (data: number[]) => {
        window.__midiOut.push([...data]);
      },
    };
    const access = {
      inputs: new Map([[input.id, input]]),
      outputs: new Map([[output.id, output]]),
      onstatechange: null,
    };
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
