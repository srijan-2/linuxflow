#!/bin/sh
# install.sh then uninstall.sh (no Shell running = the recovery path), in a throwaway HOME and D-Bus.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -m 700 "$T/run"
env -i PATH="$PATH" LANG=C.UTF-8 HOME="$T" XDG_CONFIG_HOME="$T/config" XDG_DATA_HOME="$T/data" \
  XDG_CACHE_HOME="$T/cache" XDG_RUNTIME_DIR="$T/run" ROOT="$root" GIO_USE_VFS=local GVFS_DISABLE_FUSE=1 \
  dbus-run-session -- sh -euc '
    ext=$XDG_DATA_HOME/gnome-shell/extensions/spaces@antimatter-labs
    gsettings set org.gnome.mutter dynamic-workspaces true   # as on Ubuntu; not the default in this bare session
    gsettings set org.gnome.mutter workspaces-only-on-primary true
    gsettings set org.gnome.desktop.wm.preferences num-workspaces 4
    "$ROOT/install.sh" >/dev/null
    for f in metadata.json extension.js ownership.js restore.js prefs.js model.js workspaces.js indicator.js shelf.js layout.js session.js report.js LICENSE stylesheet.css schemas/gschemas.compiled; do
      test -f "$ext/$f" || { echo "FAIL missing $f"; exit 1; }
    done
    lock=$XDG_DATA_HOME/gnome-shell/extensions/spaces-lock@antimatter-labs
    for f in metadata.json extension.js face.js guard.js media.js prefs.js prefs/lock.js ui/tokens.js ui/material.js ui/lens.js ui/motion.js art.js immersive.js status.js modules/depth/parallax.js LICENSE schemas/gschemas.compiled; do
      test -f "$lock/$f" || { echo "FAIL missing lock $f"; exit 1; }
    done
    # every import of a file of ours must be in the package
    for dir in "$ext" "$lock"; do
      find "$dir" -name "*.js" | while read -r file; do
        sed -n "s/^\(import\|export\) .* from .\(\.[^;]*\.js\).;.*/\2/p" "$file" | while read -r path; do
          test -f "$(dirname "$file")/$path" || { echo "FAIL $file imports $path, which is not there"; exit 1; }
        done || exit 1
      done || exit 1
    done
    echo "ok   installed files"
    test -s "$XDG_DATA_HOME/spaces/pre-install.dconf"
    echo "ok   settings backup"

    # an update is installed under a running Shell, whose old code goes on until logout: GSettings ends the whole Shell
    # when it reads a key that is gone. Keys of released versions, with their types:
    for key in manage-workspaces:b auto-restore:b snapshot:s workspaces:a\(ss\) new-workspace:as rename-workspace:as \
        delete-workspace:as reorder-workspace-left:as reorder-workspace-right:as; do
      test "$(gsettings --schemadir "$ext/schemas" range org.gnome.shell.extensions.spaces "${key%%:*}")" = "type ${key#*:}" ||
        { echo "FAIL settings key $key of 0.1.0 is gone or changed"; exit 1; }
    done
    gsettings --schemadir "$ext/schemas" set org.gnome.shell.extensions.spaces new-workspace "[\"<Super>n\"]"
    before=$(cat "$XDG_DATA_HOME/spaces/pre-install.dconf")
    "$ROOT/install.sh" >/dev/null
    gsettings --schemadir "$ext/schemas" get org.gnome.shell.extensions.spaces new-workspace | grep -q Super
    test "$(cat "$XDG_DATA_HOME/spaces/pre-install.dconf")" = "$before"   # still the settings from before Spaces
    echo "ok   update keeps settings, their keys and the first backup"

    # what an enabled extension leaves behind
    gjs -m "$ROOT/tests/enabled-state.js" "$ext"
    test "$(gsettings get org.gnome.mutter dynamic-workspaces)" = false
    test "$(gsettings get org.gnome.desktop.wm.preferences num-workspaces)" = 7
    test "$(gsettings get org.gnome.mutter workspaces-only-on-primary)" = false
    # the other dock, switched off for ours
    gsettings set org.gnome.shell disabled-extensions "[\"mine@x\", \"ubuntu-dock@ubuntu.com\"]"
    gsettings --schemadir "$ext/schemas" set org.gnome.shell.extensions.spaces.dock switched-off "{\"ubuntu-dock@ubuntu.com\": false}"
    # Do Not Disturb, taken by Focus
    gsettings set org.gnome.desktop.notifications show-banners false
    gsettings --schemadir "$ext/schemas" set org.gnome.shell.extensions.spaces.control focus-saved banners-on
    # tiling at the edges, and Tiling Assistant, taken by Tiling
    gsettings set org.gnome.mutter edge-tiling false
    gsettings set org.gnome.shell disabled-extensions "[\"mine@x\", \"ubuntu-dock@ubuntu.com\", \"tiling-assistant@ubuntu.com\"]"
    gsettings --schemadir "$ext/schemas" set org.gnome.shell.extensions.spaces.tiling edge-tiling-before true
    gsettings --schemadir "$ext/schemas" set org.gnome.shell.extensions.spaces.tiling paused-extensions "{\"tiling-assistant@ubuntu.com\": false}"

    mkdir -p "$XDG_CACHE_HOME/spaces/depth" "$XDG_DATA_HOME/spaces/profiles"
    "$ROOT/uninstall.sh" >/dev/null
    # one test per line: "test a && test b" failing does not stop the script
    test ! -e "$XDG_CACHE_HOME/spaces/depth"
    test -d "$XDG_DATA_HOME/spaces/profiles"
    echo "ok   caches removed, profiles kept"
    test ! -e "$ext"
    test ! -e "$lock"
    echo "ok   extension removed"
    test "$(gsettings get org.gnome.mutter dynamic-workspaces)" = true
    test "$(gsettings get org.gnome.mutter workspaces-only-on-primary)" = true
    test "$(gsettings get org.gnome.desktop.wm.preferences num-workspaces)" = 4
    gsettings get org.gnome.shell disabled-extensions | grep -q mine@x
    if gsettings get org.gnome.shell disabled-extensions | grep ubuntu-dock; then echo "FAIL the other dock is still off"; exit 1; fi
    if gsettings get org.gnome.shell disabled-extensions | grep tiling-assistant; then echo "FAIL Tiling Assistant is still off"; exit 1; fi
    test "$(gsettings get org.gnome.mutter edge-tiling)" = true
    test "$(gsettings get org.gnome.desktop.notifications show-banners)" = true
    echo "ok   settings restored without a running Shell"
    "$ROOT/uninstall.sh" >/dev/null && echo "ok   uninstall twice"
  '
