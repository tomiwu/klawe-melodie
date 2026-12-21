import { describe, expect, it } from "vitest";
import type { NoteEvent } from "../input/bus";
import type { Screen } from "../ui/state";
import {
  COOLDOWN_MS,
  HOLD_MS,
  NEXT_SONG_NOTE,
  PLAY_STOP_NOTE,
  POSITIONING_NOTE,
  PREV_SONG_NOTE,
  RECORDING_NOTE,
  createMidiControls,
  isControlNote,
  type ControlCommand,
} from "./controls";

function on(note: number): NoteEvent {
  return { type: "noteOn", note, velocity: 90 };
}

function off(note: number): NoteEvent {
  return { type: "noteOff", note, velocity: 0 };
}

function setup(screen: Screen = "home", enabled = true) {
  const state = { screen, enabled };
  const commands: ControlCommand[] = [];
  const controls = createMidiControls({
    screen: () => state.screen,
    enabled: () => state.enabled,
    onCommand: (command) => {
      commands.push(command);
    },
  });
  return { state, commands, controls };
}

describe("isControlNote", () => {
  it("accepts the five control pitches", () => {
    for (const note of [36, 38, 40, 93, 96]) {
      expect(isControlNote(note)).toBe(true);
    }
  });

  it("rejects every carol pitch", () => {
    for (let note = 62; note <= 84; note += 1) {
      expect(isControlNote(note)).toBe(false);
    }
  });

  it("exposes the documented timing", () => {
    expect(HOLD_MS).toBe(500);
    expect(COOLDOWN_MS).toBe(250);
  });
});

describe("tap keys on the home screen", () => {
  it("maps C2 to the previous carol", () => {
    const { controls, commands } = setup();
    controls.handle(on(PREV_SONG_NOTE), 0);
    expect(commands).toEqual(["prevSong"]);
  });

  it("maps D2 to the next carol", () => {
    const { controls, commands } = setup();
    controls.handle(on(NEXT_SONG_NOTE), 0);
    expect(commands).toEqual(["nextSong"]);
  });

  it("maps E2 to start play", () => {
    const { controls, commands } = setup();
    controls.handle(on(PLAY_STOP_NOTE), 0);
    expect(commands).toEqual(["startPlay"]);
  });

  it("ignores a second press inside the cooldown", () => {
    const { controls, commands } = setup();
    controls.handle(on(NEXT_SONG_NOTE), 0);
    controls.handle(off(NEXT_SONG_NOTE), 20);
    controls.handle(on(NEXT_SONG_NOTE), COOLDOWN_MS - 1);
    expect(commands).toEqual(["nextSong"]);
  });

  it("accepts a press after the cooldown", () => {
    const { controls, commands } = setup();
    controls.handle(on(NEXT_SONG_NOTE), 0);
    controls.handle(on(NEXT_SONG_NOTE), COOLDOWN_MS);
    expect(commands).toEqual(["nextSong", "nextSong"]);
  });

  it("keeps a separate cooldown for each key", () => {
    const { controls, commands } = setup();
    controls.handle(on(NEXT_SONG_NOTE), 0);
    controls.handle(on(PREV_SONG_NOTE), 10);
    expect(commands).toEqual(["nextSong", "prevSong"]);
  });

  it("does not fire again on release", () => {
    const { controls, commands } = setup();
    controls.handle(on(PREV_SONG_NOTE), 0);
    controls.handle(off(PREV_SONG_NOTE), 900);
    controls.tick(2000);
    expect(commands).toEqual(["prevSong"]);
  });
});

describe("E2 on each screen", () => {
  it("returns to the home screen with a quick press on the done screen", () => {
    const { controls, commands } = setup("done");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    expect(commands).toEqual(["stopPlay"]);
  });

  it("does not stop play with a short brush", () => {
    const { controls, commands } = setup("play");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    controls.tick(HOLD_MS - 1);
    controls.handle(off(PLAY_STOP_NOTE), HOLD_MS - 1);
    controls.tick(HOLD_MS + 100);
    expect(commands).toEqual([]);
  });

  it("stops play when held for 500 ms", () => {
    const { controls, commands } = setup("play");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    controls.tick(HOLD_MS);
    expect(commands).toEqual(["stopPlay"]);
  });

  it("fires once while held and not again on release", () => {
    const { controls, commands } = setup("play");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    controls.tick(HOLD_MS);
    controls.tick(HOLD_MS + 50);
    controls.handle(off(PLAY_STOP_NOTE), HOLD_MS + 60);
    controls.tick(HOLD_MS + 200);
    expect(commands).toEqual(["stopPlay"]);
  });

  it("does not stop a key held since the home screen", () => {
    const { controls, commands, state } = setup("home");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    state.screen = "play";
    controls.tick(HOLD_MS * 2);
    expect(commands).toEqual(["startPlay"]);
  });

  it("drops a hold when the screen leaves play", () => {
    const { controls, commands, state } = setup("play");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    state.screen = "done";
    controls.tick(HOLD_MS);
    expect(commands).toEqual([]);
  });
});

describe("hold keys", () => {
  it.each([
    [POSITIONING_NOTE, "togglePositioning"],
    [RECORDING_NOTE, "toggleRecording"],
  ] as const)("fires note %i only after a hold", (note, command) => {
    for (const screen of ["home", "play", "done"] as const) {
      const { controls, commands } = setup(screen);
      controls.handle(on(note), 0);
      controls.tick(HOLD_MS - 1);
      expect(commands).toEqual([]);
      controls.tick(HOLD_MS);
      controls.tick(HOLD_MS + 10);
      controls.handle(off(note), HOLD_MS + 20);
      expect(commands).toEqual([command]);
    }
  });

  it.each([
    [PLAY_STOP_NOTE, "play", "stopPlay"],
    [POSITIONING_NOTE, "home", "togglePositioning"],
    [RECORDING_NOTE, "home", "toggleRecording"],
  ] as const)(
    "fires note %i on release when tick never ran after the hold",
    (note, screen, command) => {
      const { controls, commands } = setup(screen);
      controls.handle(on(note), 0);
      controls.handle(off(note), HOLD_MS + 300);
      controls.tick(HOLD_MS + 400);
      expect(commands).toEqual([command]);
    },
  );

  it("does not double-fire on release when tick already fired", () => {
    const { controls, commands } = setup();
    controls.handle(on(RECORDING_NOTE), 0);
    controls.tick(HOLD_MS);
    controls.handle(off(RECORDING_NOTE), HOLD_MS + 300);
    expect(commands).toEqual(["toggleRecording"]);
  });

  it("does not fire on release before the hold time", () => {
    const { controls, commands } = setup();
    controls.handle(on(RECORDING_NOTE), 0);
    controls.handle(off(RECORDING_NOTE), HOLD_MS - 1);
    expect(commands).toEqual([]);
  });

  it("does not fire after a short brush", () => {
    const { controls, commands } = setup();
    controls.handle(on(RECORDING_NOTE), 0);
    controls.handle(off(RECORDING_NOTE), 100);
    controls.tick(HOLD_MS * 2);
    expect(commands).toEqual([]);
  });

  it("fires again for a new long press", () => {
    const { controls, commands } = setup();
    controls.handle(on(POSITIONING_NOTE), 0);
    controls.tick(HOLD_MS);
    controls.handle(off(POSITIONING_NOTE), HOLD_MS + 10);
    controls.handle(on(POSITIONING_NOTE), 1000);
    controls.tick(1000 + HOLD_MS);
    expect(commands).toEqual(["togglePositioning", "togglePositioning"]);
  });
});

describe("interception", () => {
  it("reports control notes as handled for note on and note off", () => {
    const { controls } = setup();
    expect(controls.handle(on(PREV_SONG_NOTE), 0)).toBe(true);
    expect(controls.handle(off(PREV_SONG_NOTE), 5)).toBe(true);
  });

  it("passes non-control notes through", () => {
    const { controls, commands } = setup("play");
    expect(controls.handle(on(60), 0)).toBe(false);
    expect(controls.handle(off(60), 10)).toBe(false);
    controls.tick(HOLD_MS * 2);
    expect(commands).toEqual([]);
  });

  it("passes control notes through when disabled", () => {
    const { controls, commands } = setup("home", false);
    expect(controls.handle(on(NEXT_SONG_NOTE), 0)).toBe(false);
    expect(commands).toEqual([]);
  });

  it("forgets a pending hold when disabled", () => {
    const { controls, commands, state } = setup("play");
    controls.handle(on(PLAY_STOP_NOTE), 0);
    state.enabled = false;
    controls.tick(HOLD_MS);
    state.enabled = true;
    controls.tick(HOLD_MS * 2);
    expect(commands).toEqual([]);
  });
});
