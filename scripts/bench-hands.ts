import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { handKpi } from "../src/bench/hand-kpi.ts";
import { table } from "../src/bench/table.ts";
import { readSession } from "../src/tracking/session.ts";

function benchmark(path: string) {
  const file = basename(path);
  try {
    return { file, ...handKpi(readSession(readFileSync(path, "utf8"))) };
  } catch {
    throw new Error(`Cannot read session: ${file}`);
  }
}

export function run(args: string[]) {
  const paths = args.filter((arg) => arg !== "--json");
  if (!paths.length || paths.some((path) => path.startsWith("-")))
    throw new Error("Usage: npm run bench:hands -- [--json] SESSION.json ...");
  const reports = paths.map(benchmark);
  if (args.includes("--json")) return JSON.stringify(reports, null, 2);
  return reports
    .map((report) => `${report.file}\n${table(report)}`)
    .join("\n\n");
}

if (import.meta.main) {
  try {
    console.log(run(process.argv.slice(2)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
