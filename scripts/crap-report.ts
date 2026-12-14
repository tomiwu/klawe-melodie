// Read the crap4ts JSON report and decide if the CRAP gate passes.
// Usage: node scripts/crap-report.ts <output-file> <limit>
import { readFileSync } from "node:fs";

interface Entry {
  name: string;
  module: string;
  complexity: number;
  coverage: number;
  crap: number;
}

export interface Verdict {
  ok: boolean;
  lines: string[];
}

// crap4ts prints the test runner output first. The JSON starts at the first
// line that holds only "{" and ends the output.
export function extractJson(text: string): string {
  const start = text.search(/^\{$/m);
  return start < 0 ? "" : text.slice(start).trim();
}

function describeEntry(entry: Entry): string {
  return `${entry.module} ${entry.name} complexity=${String(entry.complexity)} coverage=${String(entry.coverage)}% crap=${String(entry.crap)}`;
}

function parseEntries(json: string): Entry[] | undefined {
  try {
    const data = JSON.parse(json) as { entries?: Entry[] };
    return data.entries;
  } catch {
    return undefined;
  }
}

export function checkReport(text: string, limit: number): Verdict {
  if (!Number.isFinite(limit)) {
    return { ok: false, lines: ["crap: the limit is not a number"] };
  }
  const entries = parseEntries(extractJson(text));
  if (entries === undefined) {
    return { ok: false, lines: ["crap: no valid JSON report from crap4ts"] };
  }
  if (entries.length === 0) {
    return { ok: false, lines: ["crap: 0 units analysed (this is a failure)"] };
  }
  const lines = entries.map(describeEntry);
  const over = entries.filter((entry) => entry.crap >= limit);
  if (over.length === 0) return { ok: true, lines };
  const reasons = over.map(
    (entry) => `over the limit: ${describeEntry(entry)}`,
  );
  return { ok: false, lines: [...lines, ...reasons] };
}

// Command line glue.
if (import.meta.main) {
  const [file, limit] = process.argv.slice(2);
  const verdict = checkReport(readFileSync(file ?? "", "utf8"), Number(limit));
  console.log(verdict.lines.join("\n"));
  process.exitCode = verdict.ok ? 0 : 1;
}
