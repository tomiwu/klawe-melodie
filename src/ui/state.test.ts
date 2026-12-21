import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS } from "../settings";
import {
  initialState,
  setFingering,
  setCameraCheck,
  setHandView,
  setHints,
  setMidiControls,
  setProgram,
  setMode,
  setSong,
  setSpeed,
  setTree,
  setTreeAddress,
  transition,
  type Nav,
  type UiState,
} from "./state";

const home = initialState(DEFAULT_OPTIONS, "cicha-noc");
const on = (screen: UiState["screen"]): UiState => ({ ...home, screen });

describe("initial state", () => {
  it("starts on the home screen with the given song and options", () => {
    expect(home).toEqual({
      screen: "home",
      songId: "cicha-noc",
      options: DEFAULT_OPTIONS,
    });
  });
});

describe("screen transitions", () => {
  it("goes home -> play -> done -> home", () => {
    const playing = transition(home, "play");
    expect(playing.screen).toBe("play");
    const done = transition(playing, "finish");
    expect(done.screen).toBe("done");
    expect(transition(done, "otherSong").screen).toBe("home");
  });

  it("plays again from the done screen", () => {
    expect(transition(on("done"), "again").screen).toBe("play");
  });

  it("goes back from the play screen to home", () => {
    expect(transition(on("play"), "back").screen).toBe("home");
  });

  it("keeps the song and the options on every transition", () => {
    const state = setMode(setSong(home, "lulajze-jezuniu"), "listen");
    const next = transition(transition(state, "play"), "finish");
    expect(next.songId).toBe("lulajze-jezuniu");
    expect(next.options.mode).toBe("listen");
  });

  const allowed: Record<UiState["screen"], Nav[]> = {
    home: ["play"],
    play: ["finish", "back"],
    done: ["again", "otherSong"],
  };
  const navs: Nav[] = ["play", "finish", "back", "again", "otherSong"];
  const cases = (["home", "play", "done"] as const).flatMap((screen) =>
    navs
      .filter((nav) => !allowed[screen].includes(nav))
      .map((nav) => [screen, nav] as const),
  );

  it.each(cases)("ignores %s + %s", (screen, nav) => {
    const state = on(screen);
    expect(transition(state, nav)).toBe(state);
  });
});

describe("option changes on the home screen", () => {
  it("selects a song", () => {
    expect(setSong(home, "wsrod-nocnej-ciszy").songId).toBe(
      "wsrod-nocnej-ciszy",
    );
  });

  it("sets the mode", () => {
    expect(setMode(home, "findColour").options.mode).toBe("findColour");
  });

  it("sets the speed and rounds it to the step", () => {
    expect(setSpeed(home, 50).options.speed).toBe(50);
    expect(setSpeed(home, 43).options.speed).toBe(45);
    expect(setSpeed(home, 5).options.speed).toBe(25);
  });

  it("sets the hints", () => {
    expect(setHints(home, false).options.hints).toBe(false);
  });

  it("sets the hand view", () => {
    expect(setHandView(home, true).options.handView).toBe(true);
  });

  it("sets the camera check", () => {
    expect(home.options.cameraCheck).toBe(false);
    expect(setCameraCheck(home, true).options.cameraCheck).toBe(true);
    const playing = transition(home, "play");
    expect(setCameraCheck(playing, true)).toBe(playing);
  });

  it("sets the MIDI controls switch on the home screen only", () => {
    expect(home.options.midiControls).toBe(true);
    expect(setMidiControls(home, false).options.midiControls).toBe(false);
    const playing = transition(home, "play");
    expect(setMidiControls(playing, false)).toBe(playing);
  });

  it("sets the tree switch on the home screen only", () => {
    expect(home.options.tree).toBe(false);
    expect(setTree(home, true).options.tree).toBe(true);
    const playing = transition(home, "play");
    expect(setTree(playing, true)).toBe(playing);
  });

  it("sets a good tree address in its short form", () => {
    const next = setTreeAddress(home, "http://choinka.local:8080/");
    expect(next.options.treeAddress).toBe("choinka.local:8080");
  });

  it.each(["", "https://tree", "a b"])(
    "ignores the bad tree address %j",
    (text) => {
      expect(setTreeAddress(home, text)).toBe(home);
    },
  );

  it("sets the program", () => {
    expect(setProgram(home, 73).options.program).toBe(73);
  });

  it("ignores a program that is not in the list", () => {
    expect(setProgram(home, 5)).toBe(home);
  });

  it("sets the fingering method on the home screen only", () => {
    expect(setFingering(home, "twoHands").options.fingering).toBe("twoHands");
    expect(setFingering(home, "twoHands").options.speed).toBe(
      DEFAULT_OPTIONS.speed,
    );
  });

  it("ignores a fingering method that does not exist", () => {
    expect(setFingering(home, "fourHands")).toBe(home);
  });

  it("keeps the other options", () => {
    expect(setSpeed(home, 50).options).toEqual({
      ...DEFAULT_OPTIONS,
      speed: 50,
    });
  });

  it.each(["play", "done"] as const)("ignores changes on %s", (screen) => {
    const state = on(screen);
    expect(setSong(state, "x")).toBe(state);
    expect(setMode(state, "listen")).toBe(state);
    expect(setProgram(state, 8)).toBe(state);
    expect(setSpeed(state, 30)).toBe(state);
    expect(setHints(state, false)).toBe(state);
    expect(setHandView(state, true)).toBe(state);
    expect(setFingering(state, "none")).toBe(state);
  });
});
