#!/usr/bin/env bash
# Self-test of scripts/loop-health.sh with fake state files. Run: bash scripts/loop-health-test.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
NAME=klawe-melodie
sleep 300 & SP=$!; trap 'kill $SP 2>/dev/null; rm -rf "$T"' EXIT
now=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
expect() { # name expected_exit expected_state
  out=$(STATE_DIR="$T" bash "$HERE/loop-health.sh"); code=$?
  if [ "$code" = "$2" ] && echo "$out" | grep -q "\"state\": \"$3\""; then echo "ok   $1"; else echo "FAIL $1: exit=$code $out"; FAILED=1; fi
}
FAILED=0
echo $SP > "$T/$NAME-loop.pid"; : > "$T/$NAME-loop.log"
mk() { printf '{"phase":"%s","note":"%s","lastOutputAt":"%s","last_progress_at":"%s"}' "$1" "$2" "$now" "$now" > "$T/$NAME-loop.status.json"; }
mk implementer "" ; expect "working loop is healthy" 0 healthy
mk idle "no ready issue; open=3; failed=3,4,5; waiting=; poll every 5 min"; expect "idle with failed issues" 1 idle_with_failed_issues
mk idle "no ready issue; open=2; failed=; waiting=; poll every 5 min"; expect "idle, all blocked" 1 idle_all_blocked
mk idle "no ready issue; open=1; failed=; waiting=7; poll every 5 min"; expect "idle, one PR waiting for CI" 0 healthy
echo "You have hit your limit, resets 10:50pm (UTC)" > "$T/$NAME-loop.log"; mk implementer ""; expect "Claude limit pause" 2 claude_limit_pause
: > "$T/$NAME-loop.log"; printf '{"phase":"implementer","lastOutputAt":"2020-01-01T00:00:00.000Z","last_progress_at":"2020-01-01T00:00:00.000Z"}' > "$T/$NAME-loop.status.json"; touch -d '5 hours ago' "$T/$NAME-loop.log"; expect "no progress for hours" 1 stale
kill $SP; sleep 1; expect "dead process" 1 dead
exit $FAILED
