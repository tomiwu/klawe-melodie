import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import ts from "typescript";

export interface Verdict {
  ok: boolean;
  lines: string[];
}

export type Counts = Record<string, number>;

const SCRIPT_EXT = /\.(ts|mts|js|mjs)$/;
const HASH_EXT = /\.(sh|ya?ml)$/;
const EXCLUDED =
  /^(\.sandcastle|\.claude|\.cursor|node_modules|dist|coverage|playwright-report|test-results)\/|^scripts\/(start-loop|stop-loop|loop-health)\.sh$/;
const DIRECTIVE =
  /^(\/\/\/?|\/\*)\s*(eslint|@ts-|@vitest|prettier-ignore|v8 ignore|c8 ignore|istanbul ignore|<reference)/;
const SHELL_DIRECTIVE = /^#\s*shellcheck\b/;

export function inScope(path: string): boolean {
  if (EXCLUDED.test(path)) return false;
  return SCRIPT_EXT.test(path) || HASH_EXT.test(path);
}

function collectRanges(
  text: string,
  source: ts.SourceFile,
): Map<number, string> {
  const found = new Map<number, string>();
  const add = (ranges: ts.CommentRange[] | undefined): void => {
    for (const range of ranges ?? []) {
      found.set(range.pos, text.slice(range.pos, range.end));
    }
  };
  const visit = (node: ts.Node): void => {
    add(ts.getLeadingCommentRanges(text, node.pos));
    add(ts.getTrailingCommentRanges(text, node.end));
    node.getChildren(source).forEach(visit);
  };
  visit(source);
  return found;
}

function countScript(path: string, text: string): number {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  let total = 0;
  for (const comment of collectRanges(text, source).values()) {
    if (!DIRECTIVE.test(comment)) total += comment.split("\n").length;
  }
  return total;
}

function stripQuoted(line: string): string {
  return line.replace(/"[^"]*"|'[^']*'/g, "");
}

function hasHashComment(line: string, index: number): boolean {
  if (index === 0 && line.startsWith("#!")) return false;
  if (SHELL_DIRECTIVE.test(line.trim())) return false;
  return /(^|\s)#/.test(stripQuoted(line));
}

function countHash(text: string): number {
  return text.split("\n").filter((line, i) => hasHashComment(line, i)).length;
}

export function countComments(path: string, text: string): number {
  return HASH_EXT.test(path) ? countHash(text) : countScript(path, text);
}

function describeChange(file: string, now: number, allowed: number): string {
  if (now > allowed) {
    return `${file}: ${String(now)} comments, baseline allows ${String(allowed)}. Delete the new comments.`;
  }
  return `${file}: ${String(now)} comments, baseline holds ${String(allowed)}. Lower the baseline to ${String(now)}.`;
}

export function evaluate(counts: Counts, baseline: Counts): Verdict {
  const files = new Set([...Object.keys(counts), ...Object.keys(baseline)]);
  const lines: string[] = [];
  for (const file of [...files].sort()) {
    const now = counts[file] ?? 0;
    const allowed = baseline[file] ?? 0;
    if (now !== allowed) lines.push(describeChange(file, now, allowed));
  }
  return { ok: lines.length === 0, lines };
}

function isCounts(value: unknown): value is Counts {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(
    (count) => typeof count === "number" && Number.isInteger(count),
  );
}

export function parseBaseline(text: string): Counts {
  const data: unknown = JSON.parse(text);
  if (!isCounts(data))
    throw new Error("baseline must map file names to counts");
  return data;
}

function workingFiles(): string[] {
  const out = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  );
  return out.split("\0").filter((path) => inScope(path) && existsSync(path));
}

function countAll(files: string[]): Counts {
  const counts: Counts = {};
  for (const file of files) {
    const count = countComments(file, readFileSync(file, "utf8"));
    if (count > 0) counts[file] = count;
  }
  return counts;
}

if (import.meta.main) {
  const baseline = parseBaseline(readFileSync("comment-baseline.json", "utf8"));
  const verdict = evaluate(countAll(workingFiles()), baseline);
  console.log(verdict.ok ? "comments: ok" : verdict.lines.join("\n"));
  process.exitCode = verdict.ok ? 0 : 1;
}
