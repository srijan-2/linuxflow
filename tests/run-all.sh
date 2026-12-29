#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# The whole suite, or with an argument only the parts whose name contains it: tests/run-all.sh dock
# Module tests (tests/modules/*.js) may say how to run them, one line per run:
#   // run: SIZE=1920x1080,1280x720 EXTRA=ubuntu-dock@ubuntu.com
# KEEP=1 there: all such runs of one file share a home, fresh each time, like logins one after the other;
# and one line for a log message the test provokes on purpose (extended regular expression):
#   // expect: dock could not start
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
only=${1:-}
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export OUT="${OUT:-$root/tests/out}"
mkdir -p "$OUT"
count=0

wanted() { case $1 in *"$only"*) count=$((count + 1)); echo "--- $1" ;; *) return 1 ;; esac; }

# shell <test file> [ignored warnings]: a headless Shell must finish, with no failed check and no error of ours
shell() {
    LOG="$T/shell.log" "$root/tests/harness/run.sh" "$1" | tee "$T/out"
    bad=0
    grep -q 'SPIKE done' "$T/out" || { echo "FAIL $1 did not finish"; bad=1; }
    if grep -qE 'FAIL|JS ERROR' "$T/out"; then bad=1; fi
    if grep -iE 'spaces.*(error|warning:|critical)|already disposed|shader compilation failed' "$T/shell.log" | grep -vE "${2:-^$}"; then bad=1; fi
    if [ $bad = 1 ]; then cp "$T/shell.log" "$OUT/failed.log"; echo "full log: $OUT/failed.log"; exit 1; fi
}

if wanted unit; then
    glib-compile-schemas --strict --targetdir="$T" "$root/src/schemas"
    for test in "$root"/tests/*.test.js; do
        TMPDIR="$T" GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$T" gjs -m "$test"
    done
fi
if wanted "install and uninstall"; then "$root/tests/install.test.sh"; fi
if wanted lifecycle; then shell "$root/tests/shell-lifecycle.js"; fi
if wanted "workspaces, then a new login"; then
    export SPIKE_HOME="$T/home"; mkdir "$SPIKE_HOME"
    shell "$root/tests/shell-workspaces.js"
    shell "$root/tests/shell-relogin.js"
    unset SPIKE_HOME
fi
if wanted "layout: save, then restore after a new login at a smaller screen"; then
    export SPIKE_HOME="$T/layout-home"; mkdir "$SPIKE_HOME"
    for size in 1920x1080 1280x720; do SIZE=$size shell "$root/tests/shell-layout.js" 'unreadable layout'; done
    unset SPIKE_HOME
fi
if wanted "auto restore over repeated logins"; then
    export SPIKE_HOME="$T/auto-home"; mkdir "$SPIKE_HOME"
    for login in 0 1 2 3 4 5 6; do shell "$root/tests/shell-auto.js"; done
    unset SPIKE_HOME
fi
if wanted preferences; then shell "$root/tests/shell-prefs.js"; fi
if wanted "lock screen: basics"; then shell "$root/tests/lock.js"; fi
if wanted "lock screen: Ubuntu's session"; then MODE=ubuntu shell "$root/tests/lock.js"; fi
if wanted "lock screen: hostile programs"; then KILL=400 shell "$root/tests/lock-hostile.js" 'Spaces Lock: left'; fi
if wanted "lock screen: relocking"; then shell "$root/tests/lock-relock.js" 'Object (Gio\.DBusProxy|\.Gjs_ui_unlockDialog_UnlockDialog) '; fi
if wanted "lock screen: failures"; then
    KILL=600 shell "$root/tests/lock-failures.js" 'Spaces Lock: (left|could not)'
    shell "$root/tests/lock-broken.js" 'face\.js'
fi
if wanted "lock screen: look"; then
    for size in 1920x1080 1280x720; do SIZE=$size KILL=600 shell "$root/tests/lock-look.js"; done
fi
if wanted "lock screen: monitors"; then SIZE=1920x1080,1280x720 shell "$root/tests/lock-monitors.js"; fi
if wanted "lock screen: another clock"; then
    export EXTRA=CustomizeClockOnLockScreen@pratap.fastmail.fm
    shell "$root/tests/lock-coexist.js"
    SIZE=1280x960 shell "$root/tests/lock-prefs.js"
    unset EXTRA
fi
dock=ubuntu-dock@ubuntu.com,tiling-assistant@ubuntu.com
for setup in "1920x1080:" "1280x720:" "1920x1080:$dock"; do
    for test in shelf drag input; do
        if wanted "$test $setup"; then SIZE=${setup%%:*} EXTRA=${setup#*:} shell "$root/tests/shell-$test.js"; fi
    done
done
for test in "$root"/tests/modules/*.js; do
    [ -e "$test" ] || continue
    name=$(basename "$test" .js)
    sed -n 's,^// run: *,,p' "$test" > "$T/runs"
    [ -s "$T/runs" ] || echo > "$T/runs"
    expected=$(sed -n 's,^// expect: *,,p' "$test")
    while read -r setup <&3; do
        # shellcheck disable=SC2086
        if wanted "module $name $setup"; then (
            for v in $setup; do export "${v?}"; done
            if [ -n "${KEEP:-}" ]; then export SPIKE_HOME="$T/kept-$name"; mkdir -p "$SPIKE_HOME"; fi
            shell "$test" "$expected"
        ); fi
    done 3< "$T/runs"
done
[ $count -gt 0 ] || { echo "nothing is called \"$only\""; exit 1; }
echo "ALL PASSED ($count parts)"
