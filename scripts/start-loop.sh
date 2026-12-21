#!/usr/bin/env bash
# Start the Sandcastle loop of klawe-melodie once. Safe to call many times at the same moment.
# Paths (blueprint A4.2):
#   pid    /workspace/klawe-melodie-state/klawe-melodie-loop.pid
#   lock   /workspace/klawe-melodie-state/klawe-melodie-loop.lock
#   status /workspace/klawe-melodie-state/klawe-melodie-loop.status.json
#   log    /workspace/klawe-melodie-state/klawe-melodie-loop.log
# Podman store: /workspace/klawe-melodie-podman -> /var/tmp/klawe-melodie-podman (root disk).
# Webhook (optional, host only): /workspace/klawe-melodie-secrets/loop-webhook.env
set -euo pipefail
NAME=klawe-melodie
DIR="$(cd "$(dirname "$0")/.." && pwd)"
STATE="${STATE_DIR:-/workspace/${NAME}-state}"
SECRETS="${SECRETS:-/workspace/${NAME}-secrets}"
IMAGE="${SANDCASTLE_IMAGE:-localhost/sandcastle:${NAME}}"
mkdir -p "$STATE"
exec 9>"$STATE/${NAME}-loop.lock"
flock -n 9 || { echo "locked: another start is in progress"; exit 0; }
PIDFILE="$STATE/${NAME}-loop.pid"
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "running: pid $(cat "$PIDFILE")"; exit 0
fi
if pgrep -f "${DIR}/.sandcastle/node_modules/.bin/tsx .sandcastle/main.mts" >/dev/null; then
  echo "running: a loop process exists without a pid file"; exit 0
fi

cd "$DIR"

# Own podman wrapper: every host podman call uses cgroupfs and the file events backend.
PODMAN_BIN=/var/tmp/${NAME}-podman/bin
mkdir -p "$PODMAN_BIN"
cat > "$PODMAN_BIN/podman" <<'WRAP'
#!/usr/bin/env bash
exec /usr/bin/podman --cgroup-manager=cgroupfs --events-backend=file "$@"
WRAP
chmod 755 "$PODMAN_BIN/podman"
export PATH="$PODMAN_BIN:$PATH"

# shellcheck disable=SC1091
source scripts/podman-env.sh
command -v podman >/dev/null || { echo "podman is missing" >&2; exit 1; }

image_runnable() {
  podman image exists "$IMAGE" &&
    podman run --rm --userns=keep-id --entrypoint sh "$IMAGE" -c 'command -v claude && command -v gh && command -v node && ls /ms-playwright | grep -q chromium' >/dev/null 2>&1
}
if ! image_runnable; then
  free_root=$(df -BG --output=avail /var/tmp | tail -1 | tr -dc '0-9')
  [ "${free_root:-0}" -ge 6 ] || { echo "need ~6 GB on / for the image; free=${free_root}G" >&2; exit 1; }
  echo "image missing or not runnable: building $IMAGE (${free_root}G free on /)"
  bash scripts/build-image.sh
  image_runnable || { echo "image still not runnable: $IMAGE" >&2; exit 1; }
fi

# Never inherit a token from the parent shell. The box GH_TOKEN is invalid.
unset GH_TOKEN GITHUB_TOKEN
[ -f .sandcastle/.env ] || { echo ".sandcastle/.env is missing" >&2; exit 1; }
if grep -qE '^[[:space:]]*LOOP_WEBHOOK_(URL|KEY)=' .sandcastle/.env; then
  echo "LOOP_WEBHOOK_* must not be in .sandcastle/.env (it would enter containers)" >&2
  exit 1
fi
set -a
# shellcheck disable=SC1091
source .sandcastle/.env
set +a
WEBHOOK_ENV="${WEBHOOK_ENV:-$SECRETS/loop-webhook.env}"
if [ -f "$WEBHOOK_ENV" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$WEBHOOK_ENV"
  set +a
else
  echo "warning: $WEBHOOK_ENV is missing. Loop event POSTs are skipped." >&2
fi
[ -n "${GH_TOKEN:-}" ] || { echo "GH_TOKEN (project PAT) is missing in .sandcastle/.env" >&2; exit 1; }
[ -n "${CLAUDE_CODE_OAUTH_TOKEN:-}" ] || { echo "CLAUDE_CODE_OAUTH_TOKEN is missing in .sandcastle/.env" >&2; exit 1; }

export PROJECT="$NAME"
export STATUS_FILE="$STATE/${NAME}-loop.status.json"
export AUTO_MERGE="${AUTO_MERGE:-1}"
export IDLE_POLL_MINUTES="${IDLE_POLL_MINUTES:-5}"
export MAX_ITERATIONS="${MAX_ITERATIONS:-40}"
export LOOP_WORKERS="${LOOP_WORKERS:-1}"
if [ "${LOOP_WORKERS}" != "1" ]; then
  echo "LOOP_WORKERS must be 1 unless a dated owner rule says otherwise" >&2
  exit 1
fi
# Blueprint v0.4: Claude Code is primary. Cursor CLI fallback chain on a Claude limit (PRD D27).
export AGENT_PRIMARY="${AGENT_PRIMARY:-claude}"
export CURSOR_FALLBACK="${CURSOR_FALLBACK:-1}"
export CLAUDE_MODEL="${CLAUDE_MODEL:-claude-sonnet-5-5}"
export CURSOR_MODELS="${CURSOR_MODELS:-gemini-4-hydrogen-medium,gpt-6-luna-medium,claude-haiku-5-5-medium,gemini-4-neon-medium,gpt-6.1-sol-medium,claude-sonnet-5-5-high,claude-opus-5-5-medium}"
export CURSOR_REVIEW_MODEL="${CURSOR_REVIEW_MODEL:-gpt-6-luna-medium}"

[ -x .sandcastle/node_modules/.bin/tsx ] || (cd .sandcastle && npm ci --no-audit --no-fund)

# git reads the PAT from the environment. The token is never written to disk by this helper.
git config --local credential.helper '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'

LOG="$STATE/${NAME}-loop.log"
echo "=== start $(date -Is) ===" >>"$LOG"
python3 - "$STATUS_FILE" <<'PY'
import json, pathlib, sys, time
path = pathlib.Path(sys.argv[1])
now = time.strftime("%Y-%m-%dT%H:%M:%S%z")
path.write_text(json.dumps({
  "phase": "starting",
  "issue": None,
  "startedAt": now,
  "lastOutputAt": now,
  "last_progress_at": now,
}, indent=2) + "\n")
PY

setsid nohup bash -c "cd '$DIR' && exec '$DIR/.sandcastle/node_modules/.bin/tsx' .sandcastle/main.mts" >>"$LOG" 2>&1 9>&- &
echo $! >"$PIDFILE"
sleep 5
if ! kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  echo "loop process died; see $LOG" >&2
  exit 1
fi
echo "started: pid $(cat "$PIDFILE") log $LOG status $STATUS_FILE image $IMAGE"
