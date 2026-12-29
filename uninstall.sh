#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Removes Spaces and puts GNOME's workspace settings back.
# Also the recovery tool: works from a text console (Ctrl+Alt+F3) if the Shell is broken.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
data=${XDG_DATA_HOME:-$HOME/.local/share}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

for uuid in spaces@antimatter-labs spaces-lock@antimatter-labs; do
  gnome-extensions disable "$uuid" 2>/dev/null || true   # fails when no Shell is running
  rm -rf "${data:?}/gnome-shell/extensions/$uuid"
done
# pictures made from wallpapers; they can be made again
rm -rf "${XDG_CACHE_HOME:-$HOME/.cache}/spaces/depth" "${XDG_CACHE_HOME:-$HOME/.cache}/spaces/light"
# schema comes from the source tree, so a broken or missing install does not matter
glib-compile-schemas --targetdir="$tmp" "$here/src/schemas"
gjs -m "$here/src/restore.js" "$tmp"

echo "Spaces removed and GNOME workspace settings restored."
echo "Full pre-install settings copy: $data/spaces/pre-install.dconf"
[ ! -d "$data/spaces/profiles" ] || echo "Your profiles, with window titles, are still in $data/spaces/profiles. Delete that folder if you do not want them."
[ ! -d "$data/spaces/depth" ] || echo "The depth model is still there. Remove it with: sh $here/src/modules/depth/helper/setup.sh --remove"
