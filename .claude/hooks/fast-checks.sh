#!/usr/bin/env bash
# Fast checks for the Claude Stop hook. The full gate (with build and e2e) runs on the host later.
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"
[ -f package.json ] || exit 0
npm run -s format:check
npm run -s lint
npm run -s typecheck
npm run -s test
npm run -s crap
