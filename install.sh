#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Installs Spaces for the current user. No root. Does not enable it.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
uuid=spaces@antimatter-labs
data=${XDG_DATA_HOME:-$HOME/.local/share}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

mkdir -p -m 700 "$data/spaces"
# one-time safety copy of all settings, taken before Spaces has ever run
[ -e "$data/spaces/pre-install.dconf" ] || (umask 077; dconf dump / > "$data/spaces/pre-install.dconf")

"$here/package.sh" "$tmp" >/dev/null
gnome-extensions install --force "$tmp/$uuid.shell-extension.zip"
glib-compile-schemas "$data/gnome-shell/extensions/$uuid/schemas"

echo "Installed. Log out and back in, then run: gnome-extensions enable $uuid"
