import { describe, expect, it } from "vitest";
import {
  countComments,
  evaluate,
  inScope,
  parseBaseline,
} from "../scripts/comments";

describe("countComments in TypeScript", () => {
  it("counts a line comment", () => {
    expect(countComments("a.ts", "// note\nconst a = 1;\n")).toBe(1);
  });

  it("counts a trailing comment", () => {
    expect(countComments("a.ts", "const a = 1; // note\n")).toBe(1);
  });

  it("counts every line of a block comment", () => {
    expect(countComments("a.ts", "/*\n one\n two\n*/\nconst a = 1;\n")).toBe(4);
  });

  it("does not count a comment sign inside a string or a regex", () => {
    const text =
      'const a = "// no";\nconst b = /a\\/\\//;\nconst c = `x//y`;\n';
    expect(countComments("a.ts", text)).toBe(0);
  });

  it("does not count tool directives", () => {
    const text = [
      "#!/usr/bin/env node",
      "// eslint-disable-next-line no-console",
      "// @ts-expect-error test",
      "/* eslint-disable */",
      "// prettier-ignore",
      "/* v8 ignore next */",
      "const a = 1;",
    ].join("\n");
    expect(countComments("a.ts", text)).toBe(0);
  });

  it("counts a normal comment next to a directive", () => {
    const text = "// eslint-disable-next-line x\n// why\nconst a = 1;\n";
    expect(countComments("a.ts", text)).toBe(1);
  });
});

describe("countComments in shell and YAML", () => {
  it("does not count the shebang or a shellcheck directive", () => {
    const text = "#!/usr/bin/env bash\n# shellcheck disable=SC1091\nls\n";
    expect(countComments("a.sh", text)).toBe(0);
  });

  it("counts full-line and trailing comments", () => {
    const text = '# one\nls # two\necho "a # b" $# ${#x}\n';
    expect(countComments("a.sh", text)).toBe(2);
  });

  it("counts YAML comments", () => {
    expect(countComments("a.yml", "# note\nname: CI\n")).toBe(1);
  });
});

describe("inScope", () => {
  it("accepts source, test, e2e, scripts, config and workflow files", () => {
    for (const path of [
      "src/main.ts",
      "e2e/home.spec.ts",
      "test/a.test.ts",
      "scripts/crap.sh",
      "vite.config.ts",
      "eslint.config.js",
      ".github/workflows/ci.yml",
    ]) {
      expect(inScope(path)).toBe(true);
    }
  });

  it("rejects the loop files, tool folders, data and docs", () => {
    for (const path of [
      ".sandcastle/main.mts",
      ".claude/hooks/stop-gate.sh",
      "scripts/start-loop.sh",
      "scripts/stop-loop.sh",
      "scripts/loop-health.sh",
      "public/songs/index.json",
      "docs/PRD.md",
      "node_modules/x/index.js",
    ]) {
      expect(inScope(path)).toBe(false);
    }
  });
});

describe("evaluate", () => {
  it("passes when a file is at its baseline", () => {
    const verdict = evaluate({ "src/a.ts": 2 }, { "src/a.ts": 2 });
    expect(verdict.ok).toBe(true);
  });

  it("passes when no file has a comment", () => {
    expect(evaluate({}, {}).ok).toBe(true);
  });

  it("fails when a file has more comments than its baseline", () => {
    const verdict = evaluate({ "src/a.ts": 3 }, { "src/a.ts": 2 });
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[0]).toContain("src/a.ts");
  });

  it("fails when a file not in the baseline has a comment", () => {
    const verdict = evaluate({ "src/new.ts": 1 }, {});
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[0]).toContain("src/new.ts");
  });

  it("fails and asks to lower the baseline when a file has fewer comments", () => {
    const verdict = evaluate({ "src/a.ts": 1 }, { "src/a.ts": 2 });
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[0]).toContain("Lower");
  });

  it("asks to remove a baseline entry for a file with no comments", () => {
    const verdict = evaluate({}, { "src/gone.ts": 1 });
    expect(verdict.ok).toBe(false);
    expect(verdict.lines[0]).toContain("src/gone.ts");
  });
});

describe("parseBaseline", () => {
  it("reads a JSON object of counts", () => {
    expect(parseBaseline('{"a.ts": 2}')).toEqual({ "a.ts": 2 });
  });

  it("rejects text that is not an object of counts", () => {
    expect(() => parseBaseline("[1]")).toThrow();
    expect(() => parseBaseline('{"a.ts": "x"}')).toThrow();
  });
});
