#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Installs Spaces and Spaces Lock for the current user. No root. Does not enable them.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
data=${XDG_DATA_HOME:-$HOME/.local/share}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

mkdir -p -m 700 "$data/spaces"
# one-time safety copy of all settings, taken before Spaces has ever run
if [ ! -e "$data/spaces/pre-install.dconf" ]; then
  (umask 077; dconf dump / > "$tmp/settings") # moved when complete: a failed dump must not count as done
  mv "$tmp/settings" "$data/spaces/pre-install.dconf"
fi

"$here/package.sh" "$tmp" >/dev/null
for uuid in spaces@antimatter-labs spaces-lock@antimatter-labs; do
  gnome-extensions install --force "$tmp/$uuid.shell-extension.zip"
  glib-compile-schemas "$data/gnome-shell/extensions/$uuid/schemas"
done

echo "Installed. Log out and back in, then run: gnome-extensions enable spaces@antimatter-labs"
echo "The lock screen is separate and optional: gnome-extensions enable spaces-lock@antimatter-labs"
