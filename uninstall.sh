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
# schema comes from the source tree, so a broken or missing install does not matter
glib-compile-schemas --targetdir="$tmp" "$here/src/schemas"
gjs -m "$here/src/restore.js" "$tmp"

echo "Spaces removed and GNOME workspace settings restored."
echo "Full pre-install settings copy: $data/spaces/pre-install.dconf"
