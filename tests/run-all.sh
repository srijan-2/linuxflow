#!/bin/sh
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
glib-compile-schemas --targetdir="$T" "$root/src/schemas"
echo "--- unit"
GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$T" gjs -m "$root/tests/ownership.test.js"
GSETTINGS_BACKEND=memory gjs -m "$root/tests/model.test.js"
gjs -m "$root/tests/layout.test.js"
echo "--- install / uninstall"
"$root/tests/install.test.sh"
echo "--- headless Shell lifecycle"
LOG="$T/shell.log" "$root/spikes/run.sh" ../tests/shell-lifecycle.js | tee "$T/out"
grep -q 'SPIKE done' "$T/out"
if grep -qE 'FAIL|JS ERROR' "$T/out"; then exit 1; fi
if grep -iE 'spaces.*(error|warning|critical)|already disposed' "$T/shell.log"; then exit 1; fi
echo "--- headless Shell: workspace actions, then a new login"
export SPIKE_HOME="$T/home"; mkdir "$SPIKE_HOME"
for phase in shell-workspaces.js shell-relogin.js; do
    LOG="$T/$phase.log" "$root/spikes/run.sh" "../tests/$phase" | tee "$T/$phase.out"
    grep -q 'SPIKE done' "$T/$phase.out"
    if grep -qE 'FAIL|JS ERROR' "$T/$phase.out"; then exit 1; fi
    if grep -iE 'spaces.*(error|warning|critical)|already disposed' "$T/$phase.log"; then exit 1; fi
done
echo "--- headless Shell: save layout, then restore after a new login at a smaller screen"
export SPIKE_HOME="$T/layout-home"; mkdir "$SPIKE_HOME"
for size in 1920x1080 1280x720; do
    LOG="$T/layout.log" SIZE=$size "$root/spikes/run.sh" ../tests/shell-layout.js | tee "$T/layout.out"
    grep -q 'SPIKE done' "$T/layout.out"
    if grep -qE 'FAIL|JS ERROR' "$T/layout.out"; then exit 1; fi
    if grep -iE 'spaces.*(error|warning:|critical)|already disposed' "$T/layout.log" | grep -v 'unreadable layout'; then exit 1; fi
done
echo "--- headless Shell: auto restore over repeated logins"
export SPIKE_HOME="$T/auto-home"; mkdir "$SPIKE_HOME"
for login in 0 1 2 3 4 5 6; do
    LOG="$T/auto.log" "$root/spikes/run.sh" ../tests/shell-auto.js | tee "$T/auto.out"
    grep -q 'SPIKE done' "$T/auto.out"
    if grep -qE 'FAIL|JS ERROR' "$T/auto.out"; then exit 1; fi
    if grep -iE 'spaces.*(error|warning:|critical)|already disposed' "$T/auto.log"; then exit 1; fi
done
echo "--- headless Shell: preferences"
unset SPIKE_HOME
LOG="$T/prefs.log" "$root/spikes/run.sh" ../tests/shell-prefs.js | tee "$T/prefs.out"
grep -q 'SPIKE done' "$T/prefs.out"
if grep -qE 'FAIL|JS ERROR' "$T/prefs.out"; then exit 1; fi
if grep -iE 'spaces.*(error|warning:|critical)|already disposed' "$T/prefs.log"; then exit 1; fi
echo "--- headless Shell: card shelf"
unset SPIKE_HOME
dock=ubuntu-dock@ubuntu.com,tiling-assistant@ubuntu.com
for setup in "1920x1080:" "1280x720:" "1920x1080:$dock"; do
  for test in shelf drag input; do
    echo "$test ${setup}"
    LOG="$T/shelf.log" SIZE=${setup%%:*} EXTRA=${setup#*:} "$root/spikes/run.sh" "../tests/shell-$test.js" | tee "$T/shelf.out"
    grep -q 'SPIKE done' "$T/shelf.out"
    if grep -qE 'FAIL|JS ERROR' "$T/shelf.out"; then exit 1; fi
    if grep -iE 'spaces.*(error|warning|critical)|already disposed' "$T/shelf.log"; then exit 1; fi
  done
done
echo "ALL PASSED"
