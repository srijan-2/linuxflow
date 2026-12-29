#!/bin/sh
# SPDX-License-Identifier: GPL-2.0-or-later
# Installs what Spaces needs to tell near from far in a wallpaper: a private Python environment and the depth model
# (about 65 MB to download, 160 MB on disk), all in ~/.local/share/spaces/depth. Run it yourself, once; nothing else of
# Spaces downloads anything. Every file is checked against a fixed SHA-256.
#   setup.sh            install, or repair
#   setup.sh --remove   delete it and everything made with it
set -eu
umask 077
here=$(cd "$(dirname "$0")" && pwd)
target=${XDG_DATA_HOME:-$HOME/.local/share}/spaces/depth
python=${PYTHON:-/usr/bin/python3}

if [ "${1:-}" = --remove ]; then
    rm -rf "$target" "${XDG_CACHE_HOME:-$HOME/.cache}/spaces/depth"
    echo "Removed."
    exit 0
fi
"$python" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 12))' ||
    { echo "This needs Python 3.12, which Ubuntu 24.04 has as /usr/bin/python3." >&2; exit 1; }

# fetch <url> <sha256> <file>
fetch() {
    if [ -f "$3" ] && echo "$2  $3" | sha256sum --check --status; then return; fi
    curl --fail --location --proto '=https' --proto-redir '=https' --progress-bar --output "$3.part" "$1"
    echo "$2  $3.part" | sha256sum --check --status ||
        { rm -f "$3.part"; echo "The downloaded file is not the expected one. Nothing was changed." >&2; exit 1; }
    mv "$3.part" "$3"
}

mkdir -p "$target"
temporary=$(mktemp -d)
trap 'rm -rf "$temporary"' EXIT
cd "$temporary" # Python would import a file called numpy.py from wherever this was started
echo "Python environment…"
# Ubuntu leaves pip out of its venv module, so a fixed version is fetched and used from its own archive
pip=pip-26.3.1-py3-none-any.whl
fetch "https://files.pythonhosted.org/packages/81/58/267b69da183283de67d6f1567dca30b7725f556a5a96451a096e426097e4/$pip" \
    5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb "$temporary/$pip"
rm -rf "$target/venv"
"$python" -m venv --without-pip "$target/venv"
"$target/venv/bin/python" "$temporary/$pip/pip" --isolated --disable-pip-version-check --no-cache-dir \
    install --quiet --no-deps --only-binary :all: --require-hashes -r "$here/requirements.txt"
echo "Depth model…"
fetch https://huggingface.co/onnx-community/depth-anything-v2-small/resolve/4472b7362082ad9968fee890ca0f1e5aca36b93d/onnx/model_quantized.onnx \
    fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d "$target/model.onnx"
"$target/venv/bin/python" -c 'import numpy, onnxruntime, PIL'
echo "Done. Turn Depth off and on again in Spaces preferences to use it now."
