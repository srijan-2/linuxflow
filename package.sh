#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Builds the extension zip: ./package.sh [directory], default dist/
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/dist}
mkdir -p "$out"
gnome-extensions pack "$here/src" -o "$out" --force --extra-source="$here/LICENSE" \
  --extra-source=ownership.js --extra-source=restore.js --extra-source=model.js --extra-source=workspaces.js \
  --extra-source=indicator.js --extra-source=shelf.js --extra-source=layout.js --extra-source=session.js \
  --extra-source=report.js >/dev/null
echo "$out/spaces@antimatter-labs.shell-extension.zip"
