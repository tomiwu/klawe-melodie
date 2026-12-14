import { describe, expect, it } from "vitest";
import { pl } from "../i18n/pl";
import type { ProbeState } from "../midi/probe";
import { buildView, type AppModel } from "./views";

const home: AppModel = {
  screen: "home",
  supported: true,
  inputName: null,
  outputName: null,
  keyboardVisible: true,
  probe: { kind: "idle" },
};

const labels = (model: AppModel) =>
  buildView(model).buttons.map((button) => button.label);

describe("home view", () => {
  it("shows the unsupported message and no chip", () => {
    const view = buildView({ ...home, supported: false });
    expect(view.message).toBe(pl.noMidiSupport);
    expect(view.chip).toBeNull();
    expect(view.buttons).toEqual([]);
  });

  it("shows no keyboard and no probe button without ports", () => {
    const view = buildView(home);
    expect(view.chip).toBe("Brak klawiatury MIDI");
    expect(view.message).toBeNull();
    expect(view.buttons).toEqual([]);
  });

  it("shows the input name and the probe button", () => {
    const view = buildView({
      ...home,
      inputName: "GO:KEYS",
      outputName: "GO:KEYS",
    });
    expect(view.screen).toBe("home");
    expect(view.chip).toBe("Klawiatura podłączona: GO:KEYS");
    expect(view.buttons).toEqual([
      { action: "openProbe", label: "Sprawdź kanał" },
    ]);
  });

  it("names the keyboard by the output when the input is missing", () => {
    expect(buildView({ ...home, outputName: "GO-61K" }).chip).toBe(
      "Klawiatura podłączona: GO-61K",
    );
  });

  it("uses a placeholder for a port with no name", () => {
    const view = buildView({ ...home, inputName: "", outputName: null });
    expect(view.chip).toBe("Klawiatura podłączona: bez nazwy");
  });

  it("hides the probe button when only an input is connected", () => {
    expect(labels({ ...home, inputName: "GO:KEYS" })).toEqual([]);
  });
});

const probe = (state: ProbeState): AppModel => ({
  ...home,
  screen: "probe",
  inputName: "GO:KEYS",
  outputName: "GO:KEYS",
  probe: state,
});

describe("probe view", () => {
  it("shows the big channel number and the heard button while playing", () => {
    const view = buildView(
      probe({ kind: "playing", channel: 7, sounding: true, since: 0 }),
    );
    expect(view.screen).toBe("probe");
    expect(view.big).toBe("7");
    expect(view.message).toBe(pl.probeListen);
    expect(view.chip).toBeNull();
    expect(view.buttons.map((b) => b.label)).toEqual(["Słyszę!", "Wróć"]);
  });

  it("shows the checking text while the three notes play", () => {
    const view = buildView(
      probe({ kind: "heard", channel: 3, sent: 1, sounding: true, since: 0 }),
    );
    expect(view.big).toBe("3");
    expect(view.message).toBe(pl.probeChecking);
    expect(view.question).toBeNull();
    expect(view.buttons.map((b) => b.label)).toEqual(["Wróć"]);
  });

  it("asks the question with Tak and Nie", () => {
    const view = buildView(probe({ kind: "confirming", channel: 3 }));
    expect(view.question).toBe("Czy słyszysz trzy dźwięki?");
    expect(view.buttons).toEqual([
      { action: "yes", label: "Tak" },
      { action: "no", label: "Nie" },
    ]);
  });

  it("confirms the saved channel", () => {
    const view = buildView(probe({ kind: "saved", channel: 3 }));
    expect(view.message).toBe("Zapisano kanał 3.");
    expect(view.buttons.map((b) => b.label)).toEqual(["Wróć"]);
  });

  it("shows only the back button between rounds", () => {
    for (const state of [
      { kind: "idle" },
      { kind: "restart" },
    ] as ProbeState[]) {
      const view = buildView(probe(state));
      expect(view.big).toBeNull();
      expect(view.message).toBeNull();
      expect(view.buttons.map((b) => b.label)).toEqual(["Wróć"]);
    }
  });
});

describe("keyboard switch", () => {
  it("shows the switch on the home screen, on when the keyboard is shown", () => {
    const view = buildView(home);
    expect(view.keyboardVisible).toBe(true);
    expect(view.keyboardSwitch).toEqual({
      label: "Pokaż klawiaturę na ekranie",
      checked: true,
    });
  });

  it("shows the switch off when the keyboard is hidden", () => {
    const view = buildView({ ...home, keyboardVisible: false });
    expect(view.keyboardVisible).toBe(false);
    expect(view.keyboardSwitch?.checked).toBe(false);
  });

  it("shows the switch when Web MIDI is missing", () => {
    const view = buildView({ ...home, supported: false });
    expect(view.keyboardSwitch?.checked).toBe(true);
  });

  it("has no switch on the probe screen, but keeps the keyboard state", () => {
    const view = buildView({
      ...home,
      screen: "probe",
      keyboardVisible: false,
    });
    expect(view.keyboardSwitch).toBeNull();
    expect(view.keyboardVisible).toBe(false);
  });
});
