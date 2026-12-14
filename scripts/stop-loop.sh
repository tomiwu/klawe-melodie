#!/usr/bin/env bash
# Stop the klawe-melodie loop and its whole process tree (tsx, agents, containers of this project).
set -uo pipefail
NAME=klawe-melodie
DIR="$(cd "$(dirname "$0")/.." && pwd)"
STATE="${STATE_DIR:-/workspace/${NAME}-state}"
PIDFILE="$STATE/${NAME}-loop.pid"
if [ -f "$PIDFILE" ]; then
  pid=$(cat "$PIDFILE")
  pgid=$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')
  [ -n "$pgid" ] && kill -TERM -- "-$pgid" 2>/dev/null
  sleep 5
  [ -n "$pgid" ] && kill -KILL -- "-$pgid" 2>/dev/null
  rm -f "$PIDFILE"
fi
pkill -f "${DIR}/.sandcastle/node_modules/.bin/tsx .sandcastle/main.mts" 2>/dev/null
# shellcheck disable=SC1091
source "$DIR/scripts/podman-env.sh"
for c in $(podman --cgroup-manager=cgroupfs --events-backend=file ps -q 2>/dev/null); do
  podman --cgroup-manager=cgroupfs --events-backend=file rm -f "$c" >/dev/null 2>&1
done
echo "stopped"
