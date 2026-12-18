import { describe, expect, it } from "vitest";
import { pl } from "../i18n/pl";
import type { ProbeState } from "../midi/probe";
import { DEFAULT_OPTIONS } from "../settings";
import { buildView, type AppModel } from "./views";

const SONG_LIST = [
  { id: "wsrod-nocnej-ciszy", title: "Wśród nocnej ciszy" },
  { id: "cicha-noc", title: "Cicha noc" },
];

const home: AppModel = {
  screen: "home",
  songs: SONG_LIST,
  songId: "cicha-noc",
  options: DEFAULT_OPTIONS,
  supported: true,
  inputName: null,
  outputName: null,
  keyboardVisible: true,
  cameraAvailable: false,
  treeStatus: null,
  treeWarning: false,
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

describe("home form (PRD 4.3, D6, D11, D12)", () => {
  const form = () => buildView(home).home;

  it("lists the songs with the chosen one marked", () => {
    expect(form()?.songs).toEqual([
      {
        id: "wsrod-nocnej-ciszy",
        label: "Wśród nocnej ciszy",
        selected: false,
      },
      { id: "cicha-noc", label: "Cicha noc", selected: true },
    ]);
  });

  it("lists the three modes, Poczekaj na mnie chosen by default", () => {
    expect(form()?.modes).toEqual([
      { id: "listen", label: "Posłuchaj", selected: false },
      { id: "findColour", label: "Znajdź kolor", selected: false },
      { id: "waitForMe", label: "Poczekaj na mnie", selected: true },
    ]);
  });

  it("marks the mode of the options", () => {
    const view = buildView({
      ...home,
      options: { ...DEFAULT_OPTIONS, mode: "findColour" },
    });
    expect(view.home?.modes.filter((m) => m.selected).map((m) => m.id)).toEqual(
      ["findColour"],
    );
  });

  it("describes the tempo slider: 25 to 100, step 5, default 60 %", () => {
    expect(form()?.speed).toEqual({
      label: "Tempo",
      value: 60,
      min: 25,
      max: 100,
      step: 5,
      text: "60 %",
    });
  });

  it("shows the tempo of the options", () => {
    const view = buildView({
      ...home,
      options: { ...DEFAULT_OPTIONS, speed: 50 },
    });
    expect(view.home?.speed.value).toBe(50);
    expect(view.home?.speed.text).toBe("50 %");
  });

  it("shows the hints switch on by default and off on request", () => {
    expect(form()?.hints).toEqual({ label: "Podpowiedzi", checked: true });
    const off = buildView({
      ...home,
      options: { ...DEFAULT_OPTIONS, hints: false },
    });
    expect(off.home?.hints.checked).toBe(false);
  });

  it("lists the four sounds and selects the program of the options", () => {
    expect(form()?.sounds).toEqual([
      { id: "0", label: "Fortepian", selected: true },
      { id: "8", label: "Czelesta", selected: false },
      { id: "10", label: "Pozytywka", selected: false },
      { id: "73", label: "Flet", selected: false },
    ]);
    const flute = buildView({
      ...home,
      options: { ...DEFAULT_OPTIONS, program: 73 },
    });
    expect(flute.home?.sounds.find((item) => item.selected)?.label).toBe(
      "Flet",
    );
    expect(form()?.soundLabel).toBe("Brzmienie");
  });

  it("has the Graj button", () => {
    expect(form()?.play).toEqual({ action: "play", label: "Graj" });
  });

  it("shows the form when Web MIDI is missing", () => {
    expect(buildView({ ...home, supported: false }).home).not.toBeNull();
  });

  it("has no title on the home screen", () => {
    expect(buildView(home).title).toBeNull();
  });
});

describe("play and done views", () => {
  const play: AppModel = { ...home, screen: "play" };

  it("shows the song title and the back button on the play screen", () => {
    const view = buildView(play);
    expect(view.screen).toBe("play");
    expect(view.title).toBe("Cicha noc");
    expect(view.home).toBeNull();
    expect(view.keyboardSwitch).toBeNull();
    expect(view.chip).toBeNull();
    expect(view.buttons).toEqual([{ action: "back", label: "Wróć" }]);
  });

  it("shows no title when the song is unknown", () => {
    expect(buildView({ ...play, songId: "none" }).title).toBeNull();
  });

  it("shows Brawo! with the two buttons on the done screen", () => {
    const view = buildView({ ...home, screen: "done" });
    expect(view.screen).toBe("done");
    expect(view.message).toBe("Brawo!");
    expect(view.home).toBeNull();
    expect(view.buttons).toEqual([
      { action: "again", label: "Jeszcze raz" },
      { action: "otherSong", label: "Inna piosenka" },
    ]);
  });

  it("keeps the keyboard state on both screens", () => {
    expect(buildView({ ...play, keyboardVisible: false }).keyboardVisible).toBe(
      false,
    );
    expect(
      buildView({ ...home, screen: "done", keyboardVisible: true })
        .keyboardVisible,
    ).toBe(true);
  });
});

describe("hand view option (issue 34)", () => {
  const on = { ...DEFAULT_OPTIONS, handView: true };
  const off = { ...DEFAULT_OPTIONS, handView: false };

  it("has the switch Pokaż ułożenie rąk, on by default", () => {
    expect(buildView(home).home?.handView).toEqual({
      label: "Pokaż ułożenie rąk",
      checked: true,
    });
    expect(buildView({ ...home, options: off }).home?.handView.checked).toBe(
      false,
    );
  });

  it("shows the hand view on the play screen when the option is on", () => {
    const play: AppModel = { ...home, screen: "play" };
    expect(buildView(play).handView).toBe(true);
    expect(buildView({ ...play, options: off }).handView).toBe(false);
  });

  it("does not show the hand view on the other screens", () => {
    for (const screen of ["home", "probe", "done"] as const) {
      expect(buildView({ ...home, screen, options: on }).handView).toBe(false);
    }
  });
});

describe("fingering option", () => {
  it("has the setting Palcowanie with the three methods, one hand by default", () => {
    const form = buildView(home).home;
    expect(form?.fingeringLabel).toBe("Palcowanie");
    expect(form?.fingerings).toEqual([
      { id: "oneHand", label: "Jedna ręka", selected: true },
      { id: "twoHands", label: "Dwie ręce na zmianę", selected: false },
      { id: "none", label: "Bez palców", selected: false },
    ]);
  });

  it("marks the chosen method", () => {
    const options = { ...DEFAULT_OPTIONS, fingering: "none" } as const;
    const selected = buildView({ ...home, options }).home?.fingerings.find(
      (item) => item.selected,
    );
    expect(selected?.id).toBe("none");
  });
});

describe("camera check option (issue 36)", () => {
  const withCamera: AppModel = { ...home, cameraAvailable: true };

  it("has no switch when the browser has no camera", () => {
    expect(buildView(home).home?.cameraCheck).toBeNull();
  });

  it("has the switch Sprawdzaj palce kamerą, off by default, with a camera", () => {
    expect(buildView(withCamera).home?.cameraCheck).toEqual({
      label: "Sprawdzaj palce kamerą",
      checked: false,
    });
    const on = {
      ...withCamera,
      options: { ...DEFAULT_OPTIONS, cameraCheck: true },
    };
    expect(buildView(on).home?.cameraCheck?.checked).toBe(true);
  });
});

describe("tree section (issue 59)", () => {
  it("shows the switch off and the default address", () => {
    const tree = buildView(home).home?.tree;
    expect(tree).toEqual({
      heading: "Choinka",
      toggle: { label: "Świeć choinką", checked: false },
      addressLabel: "Adres choinki",
      address: "192.168.20.12",
      checkLabel: "Sprawdź połączenie",
      status: null,
    });
  });

  it("shows the MIDI controls switch and the key legend", () => {
    const midi = buildView(home).home?.midi;
    expect(midi?.toggle).toEqual({
      label: "Sterowanie z klawiatury MIDI",
      checked: true,
    });
    expect(midi?.legend).toHaveLength(5);
    expect(midi?.legend[0]).toEqual({ key: "C2", label: "Poprzednia kolęda" });
    const off = { ...DEFAULT_OPTIONS, midiControls: false };
    expect(buildView({ ...home, options: off }).home?.midi.toggle.checked).toBe(
      false,
    );
  });

  it("shows the saved choices", () => {
    const options = { ...DEFAULT_OPTIONS, tree: true, treeAddress: "tree:81" };
    const tree = buildView({ ...home, options }).home?.tree;
    expect(tree?.toggle.checked).toBe(true);
    expect(tree?.address).toBe("tree:81");
  });

  it.each([
    ["ok", "Połączono z choinką"],
    ["checking", "Sprawdzam połączenie…"],
    ["http", "Choinka odpowiedziała błędem"],
    ["badAddress", "Nieprawidłowy adres choinki"],
  ] as const)("shows the result %s in Polish", (treeStatus, text) => {
    expect(buildView({ ...home, treeStatus }).home?.tree.status).toBe(text);
  });

  it("asks the parent to allow the local network when the browser blocks it", () => {
    const status = buildView({ ...home, treeStatus: "network" }).home?.tree
      .status;
    expect(status).toContain("Zezwól na dostęp do sieci lokalnej w Chrome");
  });

  it("shows one warning on every screen only when the tree failed", () => {
    expect(buildView(home).warning).toBeNull();
    for (const screen of ["home", "play", "done"] as const) {
      const view = buildView({ ...home, screen, treeWarning: true });
      expect(view.warning).toBe(pl.tree.warning);
    }
  });
});
