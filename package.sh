#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Builds the two extension zips: ./package.sh [directory], default dist/
#   ./package.sh --unpacked <extensions directory>   unpacks them there instead (tests run what ships)
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
unpack=
if [ "${1:-}" = --unpacked ]; then unpack=$2; out=$tmp/zips; else out=${1:-$here/dist}; fi
mkdir -p "$out"

# the lock screen extension cannot use the other one's files, because that one is off while the screen is locked
cp -r "$here/lock" "$tmp/lock"
for file in ui/tokens.js ui/material.js ui/lens.js ui/motion.js modules/depth/backdrop.js modules/depth/paths.js modules/depth/parallax.js prefs/lock.js; do
  mkdir -p "$tmp/lock/$(dirname "$file")" && cp "$here/src/$file" "$tmp/lock/$file"
done

for source in "$here/src" "$tmp/lock"; do
  set -- --extra-source="$here/LICENSE"
  for path in "$source"/*; do
    case ${path##*/} in
      metadata.json|extension.js|prefs.js|stylesheet.css|schemas) ;; # packed by themselves
      *) set -- "$@" --extra-source="${path##*/}" ;;
    esac
  done
  gnome-extensions pack "$source" -o "$out" --force "$@" >/dev/null
  zip=$out/$(sed -n 's/.*"uuid": "\(.*\)".*/\1/p' "$source/metadata.json").shell-extension.zip
  if [ -z "$unpack" ]; then echo "$zip"; continue; fi
  dir="$unpack/$(basename "$zip" .shell-extension.zip)"
  rm -rf "$dir" && mkdir -p "$dir" && unzip -q "$zip" -d "$dir" && glib-compile-schemas "$dir/schemas"
done
