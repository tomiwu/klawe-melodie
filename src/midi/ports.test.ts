import { describe, expect, it } from "vitest";
import {
  fakeAccess,
  fakeInput,
  fakeOutput,
} from "../../test/support/fake-midi";
import { choosePort, selectPorts, watchPorts } from "./ports";

describe("choosePort", () => {
  it("returns null for no ports", () => {
    expect(choosePort([])).toBeNull();
  });

  it("prefers a GO:KEYS port, case-insensitive", () => {
    const ports = [fakeInput("Other"), fakeInput("roland go:keys")];
    expect(choosePort(ports)).toBe(ports[1]);
  });

  it("prefers a GO-61K port", () => {
    const ports = [fakeInput("Other"), fakeInput("GO-61K MIDI")];
    expect(choosePort(ports)).toBe(ports[1]);
  });

  it("falls back to the first port", () => {
    const ports = [fakeInput("Alpha"), fakeInput("Beta")];
    expect(choosePort(ports)).toBe(ports[0]);
  });

  it("handles ports with no name", () => {
    const ports = [fakeInput(null), fakeInput("GO:KEYS")];
    expect(choosePort(ports)).toBe(ports[1]);
  });

  it("ignores disconnected ports", () => {
    const gone = fakeInput("GO:KEYS");
    gone.state = "disconnected";
    const other = fakeInput("Other");
    expect(choosePort([gone, other])).toBe(other);
    expect(choosePort([gone])).toBeNull();
  });
});

describe("selectPorts", () => {
  it("chooses the input and the output separately", () => {
    const input = fakeInput("GO:KEYS");
    const output = fakeOutput("GO:KEYS");
    const access = fakeAccess([fakeInput("A"), input], [output]);
    expect(selectPorts(access)).toEqual({ input, output });
  });

  it("returns nulls when there are no ports", () => {
    expect(selectPorts(fakeAccess([], []))).toEqual({
      input: null,
      output: null,
    });
  });
});

describe("watchPorts", () => {
  it("reports the first selection at once", () => {
    const access = fakeAccess([], []);
    const seen: unknown[] = [];
    watchPorts(access, (selection) => seen.push(selection));
    expect(seen).toEqual([{ input: null, output: null }]);
  });

  it("reports a new selection on statechange", () => {
    const input = fakeInput("GO:KEYS");
    input.state = "disconnected";
    const access = fakeAccess([input], []);
    const names: (string | null | undefined)[] = [];
    watchPorts(access, (selection) => names.push(selection.input?.name));
    input.state = "connected";
    access.fireStateChange();
    expect(names).toEqual([undefined, "GO:KEYS"]);
  });

  it("stops reporting after unsubscribe", () => {
    const access = fakeAccess([], []);
    let count = 0;
    const stop = watchPorts(access, () => (count += 1));
    stop();
    access.fireStateChange();
    expect(count).toBe(1);
    expect(access.onstatechange).toBeNull();
  });
});
