#!/usr/bin/env bash
# Build the Sandcastle image of klawe-melodie in the project podman store.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$DIR/scripts/podman-env.sh"
IMAGE="${SANDCASTLE_IMAGE:-localhost/sandcastle:klawe-melodie}"
BASE=docker.io/library/node:26-bookworm-slim
mkdir -p "$DIR/.sandcastle/logs"
PM=(podman --cgroup-manager=cgroupfs --events-backend=file)
if ! "${PM[@]}" image exists "$BASE"; then
  if /usr/bin/podman image exists "$BASE" 2>/dev/null; then
    echo "loading $BASE from the default store into the project store"
    /usr/bin/podman save "$BASE" | "${PM[@]}" load
  else
    echo "pulling $BASE into the project store"
    "${PM[@]}" pull "$BASE"
  fi
fi
echo "building $IMAGE"
"${PM[@]}" build -t "$IMAGE" -f "$DIR/.sandcastle/Containerfile" "$DIR/.sandcastle" \
  2>&1 | tee -a "$DIR/.sandcastle/logs/image-build.log"
"${PM[@]}" image exists "$IMAGE"
echo "built $IMAGE"
