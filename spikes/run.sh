#!/bin/sh
# Run one spike in a headless GNOME Shell with its own HOME, D-Bus and dconf.
# Usage: ./run.sh spikeN.js
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$here/out"
# SPIKE_HOME keeps the home directory between runs, to stand in for logging in again
if [ -n "${SPIKE_HOME:-}" ]; then T=$SPIKE_HOME; else T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; fi
mkdir -p -m 700 "$T/run"
ext="$T/data/gnome-shell/extensions/runner@spikes"
mkdir -p "$ext" && cp "$here"/runner/* "$ext"/
app="$T/data/gnome-shell/extensions/spaces@antimatter-labs"
rm -rf "$app" && cp -r "$here/../src" "$app" && glib-compile-schemas "$app/schemas"
# copies of the user's installed extensions named in EXTRA run inside the isolated Shell only
for id in $(echo "${EXTRA:-}" | tr ',' ' '); do
    src="$HOME/.local/share/gnome-shell/extensions/$id"
    [ ! -d "$src" ] || cp -r "$src" "$T/data/gnome-shell/extensions/"
done
# DCONF: a `dconf dump` of /org/gnome/shell/extensions/ to load first
[ -z "${DCONF:-}" ] || cp "$DCONF" "$T/extension-settings.ini"
env -i PATH="$PATH" LANG=C.UTF-8 HOME="$T" SPIKE="$here/$1" OUT="${OUT:-$here/out}" SIZE="${SIZE:-1920x1080}" EXTRA="${EXTRA:-}" MODE="${MODE:-}" \
  XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" \
  XDG_RUNTIME_DIR="$T/run" XDG_DATA_DIRS=/usr/local/share:/usr/share \
  XDG_CURRENT_DESKTOP=ubuntu:GNOME XDG_SESSION_TYPE=wayland GIO_USE_VFS=local NO_AT_BRIDGE=1 \
  dbus-run-session -- sh -c '
    gsettings set org.gnome.shell enabled-extensions "[\"runner@spikes\"]"
    gsettings set org.gnome.shell welcome-dialog-last-shown-version 99
    [ ! -e "$HOME/extension-settings.ini" ] || dconf load /org/gnome/shell/extensions/ < "$HOME/extension-settings.ini"
    timeout 240 gnome-shell ${MODE:+--mode=$MODE} --wayland --headless --no-x11 --wayland-display=spikes-0 \
      --virtual-monitor "${SIZE:-1920x1080}"
    [ $? != 124 ] || echo "SPIKE FAIL timed out"' 2>&1 | tee "${LOG:-/dev/null}" | grep -E "SPIKE|SPACES-IDS|JS ERROR" || true
