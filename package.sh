#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Builds the extension zips: ./package.sh [directory], default dist/
#   ./package.sh --unpacked <extensions directory>   unpacks them there instead (tests run what ships)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
unpack=
if [ "${1:-}" = --unpacked ]; then unpack=$2; out=$(mktemp -d); trap 'rm -rf "$out"' EXIT; else out=${1:-$here/dist}; fi
mkdir -p "$out"

set -- --extra-source="$here/LICENSE"
for path in "$here"/src/*; do
  case ${path##*/} in
    metadata.json|extension.js|prefs.js|stylesheet.css|schemas) ;; # packed by themselves
    *) set -- "$@" --extra-source="${path##*/}" ;;
  esac
done
gnome-extensions pack "$here/src" -o "$out" --force "$@" >/dev/null

for zip in "$out"/spaces*.shell-extension.zip; do
  if [ -z "$unpack" ]; then echo "$zip"; continue; fi
  dir="$unpack/$(basename "$zip" .shell-extension.zip)"
  rm -rf "$dir" && mkdir -p "$dir" && unzip -q "$zip" -d "$dir" && glib-compile-schemas "$dir/schemas"
done
