import { describe, expect, it } from "vitest";
import {
  fakeAccess,
  fakeInput,
  fakeOutput,
  type FakeAccess,
} from "../test/support/fake-midi";
import { createApp } from "./app";
import { OUT_CHANNEL_KEY, type StorageLike } from "./settings";
import type { View } from "./ui/views";

function setup(access: FakeAccess | null | "reject" = fakeAccess([], [])) {
  let time = 0;
  const views: View[] = [];
  const data: Record<string, string> = {};
  const storage: StorageLike = {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
  const requestMidi =
    access === null
      ? null
      : () =>
          access === "reject"
            ? Promise.reject(new Error("denied"))
            : Promise.resolve(access);
  const app = createApp({
    requestMidi,
    storage,
    clock: { now: () => time },
    render: (view) => views.push(view),
  });
  return {
    app,
    views,
    data,
    last: () => views.at(-1) as View,
    advance: (ms: number) => {
      for (let spent = 0; spent < ms; spent += 50) {
        time += 50;
        app.tick();
      }
    },
  };
}

const connected = () => {
  const output = fakeOutput();
  const access = fakeAccess([fakeInput()], [output]);
  return { access, output };
};

describe("app start", () => {
  it("shows the Polish message when Web MIDI is missing", async () => {
    const { app, last } = setup(null);
    await app.start();
    expect(last().message).toBe(
      "Ta przeglądarka nie obsługuje MIDI. Użyj Chrome lub Edge.",
    );
    expect(last().chip).toBeNull();
  });

  it("shows the connected keyboard", async () => {
    const { app, last } = setup(connected().access);
    await app.start();
    expect(last().chip).toBe("Klawiatura podłączona: GO:KEYS");
  });

  it("shows no keyboard when there are no ports", async () => {
    const { app, last } = setup();
    await app.start();
    expect(last().chip).toBe("Brak klawiatury MIDI");
  });

  it("shows no keyboard when the permission is denied", async () => {
    const { app, last } = setup("reject");
    await app.start();
    expect(last().chip).toBe("Brak klawiatury MIDI");
  });

  it("follows connect and disconnect", async () => {
    const input = fakeInput();
    const output = fakeOutput();
    const access = fakeAccess([input], [output]);
    const { app, last } = setup(access);
    await app.start();
    input.state = "disconnected";
    output.state = "disconnected";
    access.fireStateChange();
    expect(last().chip).toBe("Brak klawiatury MIDI");
    input.state = "connected";
    output.state = "connected";
    access.fireStateChange();
    expect(last().chip).toBe("Klawiatura podłączona: GO:KEYS");
  });

  it("draws the same view only once", async () => {
    const { app, views } = setup(connected().access);
    await app.start();
    const count = views.length;
    app.tick();
    app.tick();
    expect(views).toHaveLength(count);
  });
});

describe("app probe", () => {
  it("ignores the probe button without an output", async () => {
    const access = fakeAccess([fakeInput()], []);
    const { app, last } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    expect(last().screen).toBe("home");
  });

  it("finds channel 3 and saves it", async () => {
    const { access, output } = connected();
    const { app, last, advance, data } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    expect(last().screen).toBe("probe");
    expect(last().big).toBe("1");
    advance(2000);
    expect(last().big).toBe("3");
    app.dispatch("heard");
    advance(2200);
    expect(last().question).toBe("Czy słyszysz trzy dźwięki?");
    app.dispatch("yes");
    expect(data[OUT_CHANNEL_KEY]).toBe("3");
    expect(last().message).toBe("Zapisano kanał 3.");
    const noteOns = output.sent
      .filter(([status]) => (status ?? 0) >= 0x90 && (status ?? 0) < 0xa0)
      .map(([status, note, velocity]) => [status, note, velocity]);
    expect(noteOns.slice(0, 3)).toEqual([
      [0x90, 60, 90],
      [0x91, 60, 90],
      [0x92, 60, 90],
    ]);
    expect(noteOns.slice(3).map(([status]) => status)).toEqual([
      0x92, 0x92, 0x92,
    ]);
  });

  it("does not save on No and starts again at channel 1", async () => {
    const { access } = connected();
    const { app, last, advance, data } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    advance(1000);
    app.dispatch("heard");
    advance(2200);
    app.dispatch("no");
    advance(100);
    expect(last().big).toBe("1");
    expect(data[OUT_CHANNEL_KEY]).toBeUndefined();
  });

  it("goes back home and stops the note", async () => {
    const { access, output } = connected();
    const { app, views, last } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    const before = views.length;
    app.dispatch("back");
    expect(views.slice(before).map((view) => view.screen)).toEqual(["home"]);
    expect(last().screen).toBe("home");
    expect(output.sent).toEqual([
      [0x90, 60, 90],
      [0x80, 60, 0],
    ]);
  });

  it("does not send notes after the output is gone", async () => {
    const { access, output } = connected();
    const { app, advance } = setup(access);
    await app.start();
    app.dispatch("openProbe");
    output.state = "disconnected";
    access.fireStateChange();
    const before = output.sent.length;
    advance(1000);
    expect(output.sent).toHaveLength(before);
  });

  it("does not tick the probe on the home screen", async () => {
    const { access, output } = connected();
    const { app, advance } = setup(access);
    await app.start();
    advance(3000);
    expect(output.sent).toEqual([]);
  });
});
