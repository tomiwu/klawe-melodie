#!/usr/bin/env bash
# Source this file. Stable podman env for klawe-melodie only (blueprint A4.2).
# Storage lives on the root disk (/var/tmp/klawe-melodie-podman). /workspace is 86 % full.
_repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export XDG_RUNTIME_DIR=/tmp/xdg-runtime-klawe-melodie
mkdir -p "$XDG_RUNTIME_DIR/libpod/tmp" && chmod 700 "$XDG_RUNTIME_DIR"
mkdir -p "$HOME/.config/containers/klawe-melodie"
install -D -m 644 "$_repo/.sandcastle/podman-storage.conf" "$HOME/.config/containers/klawe-melodie/storage.conf"
install -D -m 644 "$_repo/.sandcastle/containers.conf" "$HOME/.config/containers/klawe-melodie/containers.conf"
export CONTAINERS_STORAGE_CONF="$HOME/.config/containers/klawe-melodie/storage.conf"
export CONTAINERS_CONF="$HOME/.config/containers/klawe-melodie/containers.conf"
export TMPDIR=/var/tmp/klawe-melodie-podman/tmp
mkdir -p "$TMPDIR" /var/tmp/klawe-melodie-podman/worktrees /var/tmp/klawe-melodie-podman/containers/storage
[ -e /workspace/klawe-melodie-podman ] || ln -s /var/tmp/klawe-melodie-podman /workspace/klawe-melodie-podman
if [ ! -L "$_repo/.sandcastle/worktrees" ]; then
  rm -rf "$_repo/.sandcastle/worktrees"
  ln -s /var/tmp/klawe-melodie-podman/worktrees "$_repo/.sandcastle/worktrees"
fi
# Preflight: refuse a desktop-session XDG path.
case "$XDG_RUNTIME_DIR" in
  /run/user/*) echo "XDG_RUNTIME_DIR points at a desktop session: $XDG_RUNTIME_DIR" >&2; return 1 2>/dev/null || exit 1 ;;
esac
unset DBUS_SESSION_BUS_ADDRESS _repo
