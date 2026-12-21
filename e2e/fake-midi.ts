import type { Page } from "@playwright/test";
import type { Recording } from "../src/midi/recording";

declare global {
  interface Window {
    __midiOut: number[][];
    __midiOutStamps: (number | null)[];
    __playBars?: () => {
      pitch: number;
      frontZ: number;
      backZ: number;
      x: number;
      finger: number | null;
      hand: "L" | "R" | null;
    }[];
    __playHand?: () => {
      visible: boolean;
      x: number;
      finger: number | null;
      hand: "L" | "R" | null;
      mirrored: boolean;
      down: number[];
    };
    __playPads?: () => {
      pitch: number;
      glow: boolean;
      flash: number;
      pulse: number;
      wrong: number;
    }[];
    __handSeen: Set<string>;
    __padSeen: { flash: number; wrong: number; pulse: number; glow: number };
    __midiSend: (data: number[]) => void;
    __midiReplay: (recording: Recording, factor?: number) => Promise<void>;
  }
}

const DEFAULT_PORT_NAME = "GO:KEYS";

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
    window.__midiSend = (data) => {
      input.onmidimessage?.({ data: Uint8Array.from(data) });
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
