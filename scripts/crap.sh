#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
LIMIT=6
out="$(mktemp)"
trap 'rm -f "$out"' EXIT
npx crap4ts --fail-on-crap "$LIMIT" --json --exclude .test --exclude main.ts >"$out" || true
node scripts/crap-report.ts "$out" "$LIMIT"
