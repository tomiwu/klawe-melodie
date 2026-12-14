import { describe, expect, it } from "vitest";
import { fakeInput } from "../../test/support/fake-midi";
import { createInputBinder } from "./input";

describe("createInputBinder", () => {
  it("passes each message of the bound input", () => {
    const seen: number[][] = [];
    const bind = createInputBinder((data) => seen.push([...data]));
    const input = fakeInput();
    bind(input);
    input.emit([0x90, 60, 90]);
    input.emit([0x80, 60, 0]);
    expect(seen).toEqual([
      [0x90, 60, 90],
      [0x80, 60, 0],
    ]);
  });

  it("ignores an event with no data", () => {
    const seen: number[][] = [];
    const bind = createInputBinder((data) => seen.push([...data]));
    const input = fakeInput();
    bind(input);
    input.onmidimessage?.({ data: null });
    expect(seen).toEqual([]);
  });

  it("moves from the old input to the new one", () => {
    const seen: number[][] = [];
    const bind = createInputBinder((data) => seen.push([...data]));
    const first = fakeInput();
    const second = fakeInput();
    bind(first);
    bind(second);
    expect(first.onmidimessage).toBeNull();
    first.emit([0x90, 1, 1]);
    second.emit([0x90, 2, 2]);
    expect(seen).toEqual([[0x90, 2, 2]]);
  });

  it("keeps the same input when it is bound again", () => {
    const seen: number[][] = [];
    const bind = createInputBinder((data) => seen.push([...data]));
    const input = fakeInput();
    bind(input);
    bind(input);
    input.emit([0x90, 3, 3]);
    expect(seen).toHaveLength(1);
  });

  it("unbinds with null", () => {
    const seen: number[][] = [];
    const bind = createInputBinder((data) => seen.push([...data]));
    const input = fakeInput();
    bind(input);
    bind(null);
    expect(input.onmidimessage).toBeNull();
  });
});
