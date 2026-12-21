#!/usr/bin/env bash
# Health check for the loop-health routine. Prints one JSON line. No secrets, no log tail.
# Exit 0: healthy (process alive, progress in the last MAX_AGE_MIN minutes (default 90),
#         and the loop is not idle with failed or blocked issues).
# Exit 1: dead, stale, or idle while open Sandcastle issues remain (failed, or blocked with no waiting PR).
# Exit 2: pause for a Claude usage limit (reset time in the log).
set -uo pipefail
NAME=klawe-melodie
STATE="${STATE_DIR:-/workspace/${NAME}-state}"
MAX_AGE_MIN="${MAX_AGE_MIN:-90}"
PIDFILE="$STATE/${NAME}-loop.pid"
STATUS="$STATE/${NAME}-loop.status.json"
LOG="$STATE/${NAME}-loop.log"
alive=false
if [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then alive=true; fi
python3 - "$STATUS" "$LOG" "$alive" "$MAX_AGE_MIN" <<'PY'
import json, os, re, sys, time
from datetime import datetime
status_path, log_path, alive, max_age = sys.argv[1], sys.argv[2], sys.argv[3] == "true", float(sys.argv[4])
st = {}
try:
    st = json.load(open(status_path))
except Exception:
    pass
def age_min(ts):
    try:
        return (time.time() - datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()) / 60
    except Exception:
        return None
ages = [a for a in (age_min(st.get("last_progress_at", "")), age_min(st.get("lastOutputAt", ""))) if a is not None]
try:
    ages.append((time.time() - os.path.getmtime(log_path)) / 60)
except OSError:
    pass
age = min(ages) if ages else None
tail = ""
try:
    with open(log_path, "rb") as f:
        f.seek(max(0, os.path.getsize(log_path) - 20000))
        tail = f.read().decode("utf8", "replace")
except OSError:
    pass
reset = re.findall(r"resets? [^\n]{0,40}", tail)
note = st.get("note") or ""
def nums(key):
    m = re.search(key + r"=([0-9,]*)", note)
    return [x for x in (m.group(1).split(",") if m else []) if x]
failed, waiting = nums("failed"), nums("waiting")
m = re.search(r"open=(\d+)", note)
open_count = int(m.group(1)) if m else None
state, code = "healthy", 0
if not alive:
    state, code = "dead", 1
elif alive and reset and "limit" in tail[-3000:].lower():
    state, code = "claude_limit_pause", 2
elif st.get("phase") == "idle" and open_count and failed:
    state, code = "idle_with_failed_issues", 1
elif st.get("phase") == "idle" and open_count and not waiting:
    state, code = "idle_all_blocked", 1
elif age is None or age > max_age:
    state, code = "stale", 1
print(json.dumps({"alive": alive, "state": state, "progress_age_min": None if age is None else round(age, 1),
                  "phase": st.get("phase"), "issue": st.get("issue"), "model": st.get("model"),
                  "open_sandcastle": open_count, "failed": failed, "waiting": waiting,
                  "reset_hint": reset[-1] if reset else None, "log": log_path}))
sys.exit(code)
PY
