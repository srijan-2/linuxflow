#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Runs one test inside a headless GNOME Shell with its own HOME, session bus, system bus and dconf.
# Usage: tests/harness/run.sh tests/shell-something.js
#   SIZE=1920x1080[,1280x720]  one virtual monitor per entry
#   MODULES=dock,motion        optional Spaces modules to switch on ("none" by default)
#   EXTRA=uuid,uuid            installed extensions to copy in   DCONF=file  their settings
#   SPIKE_HOME=dir             keep the home between runs, to stand in for logging in again
#   GLASS=1                    for tests that can also run with the Glass module
#   LOG=file  OUT=dir  MODE=ubuntu  KILL=240 (seconds)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
test=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
out=${OUT:-$root/tests/out}
mkdir -p "$out"

# at most SLOTS shells at once on this machine, whichever checkout they come from
lock=${TMPDIR:-/tmp}/spaces-shell-$(id -u)
while :; do
    slot=1
    while [ "$slot" -le "${SLOTS:-2}" ]; do
        exec 9>"$lock-$slot.lock"
        flock -n 9 && break 2
        slot=$((slot + 1))
    done
    sleep 1
done

if [ -n "${SPIKE_HOME:-}" ]; then T=$SPIKE_HOME; else T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; fi
mkdir -p -m 700 "$T/run"
mkdir -p "$T/Desktop" # the desktop icons extension of MODE=ubuntu wants one
# Services no test needs. They would hold a third of a nested Shell's inotify instances, and a user has only 128 for
# all programs, the real session included.
mkdir -p "$T/data/dbus-1/services"
for file in /usr/share/dbus-1/services/org.gnome.evolution.dataserver.* /usr/share/dbus-1/services/org.gnome.OnlineAccounts.service \
    /usr/share/dbus-1/services/org.gnome.Identity.service /usr/share/dbus-1/services/org.gtk.vfs.*VolumeMonitor.service; do
    [ ! -e "$file" ] || printf '[D-BUS Service]\nName=%s\nExec=/bin/false\n' "$(basename "$file" .service)" >"$T/data/dbus-1/services/$(basename "$file")"
done
extensions="$T/data/gnome-shell/extensions"
mkdir -p "$extensions/runner@spikes" && cp "$here"/runner/* "$extensions/runner@spikes/"
rm -rf "$extensions"/spaces*
"$root/package.sh" --unpacked "$extensions"
for id in $(echo "${EXTRA:-}" | tr ',' ' '); do
    src="$HOME/.local/share/gnome-shell/extensions/$id"
    [ ! -d "$src" ] || cp -r "$src" "$extensions/"
done
[ -z "${DCONF:-}" ] || cp "$DCONF" "$T/extension-settings.ini"

monitors=
for size in $(echo "${SIZE:-1920x1080}" | tr ',' ' '); do monitors="$monitors --virtual-monitor $size"; done

env -i PATH=/usr/local/bin:/usr/bin:/bin LANG=C.UTF-8 HOME="$T" SPIKE="$test" OUT="$out" SIZE="${SIZE:-1920x1080}" \
  EXTRA="${EXTRA:-}" MODULES="${MODULES:-}" MODE="${MODE:-}" GLASS="${GLASS:-}" MONITORS="$monitors" KILL="${KILL:-240}" MOCKS="$here/mocks.py" \
  XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" XDG_CACHE_HOME="$T/cache" XDG_STATE_HOME="$T/state" \
  XDG_RUNTIME_DIR="$T/run" XDG_DATA_DIRS=/usr/local/share:/usr/share \
  XDG_CURRENT_DESKTOP=ubuntu:GNOME XDG_SESSION_TYPE=wayland XDG_SESSION_ID=mock GIO_USE_VFS=local NO_AT_BRIDGE=1 \
  DBUS_SYSTEM_BUS_ADDRESS="unix:path=$T/run/system-bus" \
  dbus-run-session -- sh -c '
    # never the real system bus: a nested Shell there joins the real login session and can lock it,
    # and could switch real Wi-Fi, Bluetooth or brightness
    dbus-daemon --session --nofork --nopidfile --address="$DBUS_SYSTEM_BUS_ADDRESS" & bus=$!
    /usr/bin/python3 "$MOCKS" & mocks=$!
    trap "kill $mocks $bus 2>/dev/null" EXIT
    until [ -e "$XDG_RUNTIME_DIR/mocks-ready" ]; do sleep 0.05; done
    gsettings set org.gnome.shell enabled-extensions "[\"runner@spikes\"]"
    gsettings set org.gnome.shell welcome-dialog-last-shown-version 99
    [ ! -e "$HOME/extension-settings.ini" ] || dconf load /org/gnome/shell/extensions/ < "$HOME/extension-settings.ini"
    timeout "$KILL" gnome-shell ${MODE:+--mode=$MODE} --wayland --headless --no-x11 --wayland-display=spikes-0 $MONITORS
    status=$?
    rm -f "$XDG_RUNTIME_DIR/mocks-ready"
    [ $status != 124 ] || echo "SPIKE FAIL timed out"
    [ $status = 0 ] || [ $status = 124 ] || echo "SPIKE FAIL the Shell exited with status $status"' 2>&1 |
  tee "${LOG:-/dev/null}" | grep -E --line-buffered "SPIKE|JS ERROR" || true
