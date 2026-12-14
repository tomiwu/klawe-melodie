import { describe, expect, it } from "vitest";
import { REDACTED, redact } from "../scripts/redact";

// Fake values only. Build them from parts, so no scanner sees a token shape.
const fakePat = [
  "github",
  "pat",
  "11AAAAAAA0",
  "abcdefghijklmnopqrstuvwxyz0123456789ABCD",
].join("_");
const fakeGhp = ["ghp", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefgh12"].join("_");
const fakeClaude = [
  "sk",
  "ant",
  "oat01",
  "abcdefghijklmnopqrstuvwxyz012345",
].join("-");
const fakeOauth = "oauth-value-1234567890";
const fakeCursor = "cursor-value-1234567890";
const fakeKey = "webhook-key-value-1234567890";

describe("redact", () => {
  it("removes the values of the secret variables", () => {
    const env = {
      GH_TOKEN: fakePat,
      CLAUDE_CODE_OAUTH_TOKEN: fakeOauth,
      CURSOR_API_KEY: fakeCursor,
      LOOP_WEBHOOK_KEY: fakeKey,
    };
    const text = [fakePat, fakeOauth, fakeCursor, fakeKey].join(" | ");
    const clean = redact(text, env);
    for (const secret of [fakePat, fakeOauth, fakeCursor, fakeKey]) {
      expect(clean).not.toContain(secret);
    }
    expect(clean).toBe(Array(4).fill(REDACTED).join(" | "));
  });

  it("removes token shapes with no variable set", () => {
    const clean = redact(`a ${fakePat} b ${fakeGhp} c ${fakeClaude}`, {});
    expect(clean).toBe(`a ${REDACTED} b ${REDACTED} c ${REDACTED}`);
  });

  it("keeps text that holds no secret", () => {
    expect(redact("plain line", { GH_TOKEN: fakePat })).toBe("plain line");
  });

  it("ignores variables that are unset or too short", () => {
    expect(redact("abc", { GH_TOKEN: "", CURSOR_API_KEY: "abc" })).toBe("abc");
  });

  it("fails when the fake PAT stays in the output", () => {
    const clean = redact(`token ${fakePat}`, { GH_TOKEN: fakePat });
    expect(clean.includes(fakePat)).toBe(false);
  });
});
