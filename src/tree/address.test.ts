import { describe, expect, it } from "vitest";
import { DEFAULT_TREE_ADDRESS, parseAddress } from "./address";

describe("parseAddress", () => {
  it("uses the documented default", () => {
    expect(DEFAULT_TREE_ADDRESS).toBe("192.168.20.12");
    expect(parseAddress(DEFAULT_TREE_ADDRESS)).toEqual({
      ok: true,
      address: "192.168.20.12",
      origin: "http://192.168.20.12",
    });
  });

  it.each([
    ["choinka.local", "choinka.local"],
    ["  choinka  ", "choinka"],
    ["10.0.0.5:8080", "10.0.0.5:8080"],
    ["http://10.0.0.5:81", "10.0.0.5:81"],
    ["HTTP://tree.lan/", "tree.lan"],
  ])("accepts %j", (text, address) => {
    expect(parseAddress(text)).toEqual({
      ok: true,
      address,
      origin: `http://${address}`,
    });
  });

  it.each(["", "   "])("rejects the empty value %j", (text) => {
    expect(parseAddress(text)).toEqual({ ok: false, reason: "empty" });
  });

  it.each(["https://10.0.0.5", "ftp://tree", "ws://tree"])(
    "rejects the scheme in %j",
    (text) => {
      expect(parseAddress(text)).toEqual({ ok: false, reason: "scheme" });
    },
  );

  it.each([
    "tree/api",
    "tree:",
    "tree:0",
    "tree:65536",
    "tree:abc",
    "a b",
    "-tree",
    "tree:80:90",
    "http://",
    "user@tree",
  ])("rejects the bad format %j", (text) => {
    expect(parseAddress(text)).toEqual({ ok: false, reason: "format" });
  });
});
