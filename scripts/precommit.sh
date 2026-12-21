#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for step in format:check lint lint:comments typecheck test crap build test:e2e; do
  echo "==> npm run $step"
  npm run "$step"
done
echo "precommit: all steps passed"
