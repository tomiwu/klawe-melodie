#!/usr/bin/env bash
# CRAP gate: every unit must have CRAP below 6, and at least one unit must be analysed.
# Prints one line per unit.
set -euo pipefail
cd "$(dirname "$0")/.."
LIMIT=6
out="$(mktemp)"
trap 'rm -f "$out"' EXIT
# crap4ts exits 1 when a unit is over the limit. crap-report.ts gives the verdict.
npx crap4ts --fail-on-crap "$LIMIT" --json --exclude .test --exclude main.ts >"$out" || true
node scripts/crap-report.ts "$out" "$LIMIT"
