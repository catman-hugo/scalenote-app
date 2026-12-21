#!/bin/sh
# Builds and runs the 3DS app's tests on a computer (Linux, with gcc), with the address and
# undefined-behaviour checkers on, so a read past the end of a line shows up here. Everything
# tested here is plain C; only drawing on the screens needs a 3DS.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
flags="-std=gnu11 -Wall -Wextra -Werror -fsanitize=address,undefined -g -I$here/include -I$here/tests"
build() {
  name=$1
  shift
  # shellcheck disable=SC2086
  gcc $flags "$@" -o "$work/$name" -lm
  "$work/$name"
}
build markdown "$here/tests/markdown_test.c" "$here/source/markdown.c" "$here/source/text.c"
build layout "$here/tests/layout_test.c" "$here/source/layout.c" "$here/source/markdown.c" "$here/source/text.c"
build canvas "$here/tests/canvas_test.c" "$here/source/canvas.c" "$here/source/json.c" "$here/source/vault.c" "$here/source/text.c"
build picture "$here/tests/picture_test.c" "$here/source/picture.c" "$here/source/stb.c"
mkdir -p "$work/vault"
build vault_test "-DVAULT_ROOT=\"$work/vault\"" "$here/tests/vault_test.c" "$here/source/vault.c" "$here/source/json.c" "$here/source/text.c"
build sample "-DVAULT_ROOT=\"$here/sample/vault\"" "$here/tests/sample_test.c" "$here/source/vault.c" "$here/source/json.c" "$here/source/text.c" "$here/source/markdown.c" "$here/source/canvas.c" "$here/source/layout.c" "$here/source/picture.c" "$here/source/stb.c"
mkdir -p "$work/inkfiles"
build ink "-DINK_ROOT=\"$work/inkfiles\"" "$here/tests/ink_test.c" "$here/source/ink.c" "$here/source/canvas.c" "$here/source/json.c" "$here/source/vault.c" "$here/source/text.c" "$here/source/platform.c" "$here/source/sha256.c" "$here/source/monocypher.c"
mkdir -p "$work/writefiles"
build write "-DINK_ROOT=\"$work/writefiles\"" "$here/tests/write_test.c" "$here/source/write.c" "$here/source/ink.c" "$here/source/canvas.c" "$here/source/json.c" "$here/source/vault.c" "$here/source/text.c" "$here/source/platform.c" "$here/source/sha256.c" "$here/source/monocypher.c"
build noise "-DNOISE_VECTORS=\"$here/tests/noise-vectors.txt\"" "$here/tests/noise_test.c" "$here/source/noise.c" "$here/source/sha256.c" "$here/source/monocypher.c"
build sync "-DSYNC_ROOT=\"$work/sync\"" "$here/tests/sync_test.c" "$here/source/sync.c" "$here/source/link.c" "$here/source/platform.c" "$here/source/noise.c" "$here/source/sha256.c" "$here/source/monocypher.c" "$here/source/text.c" "$here/source/ink.c" "$here/source/canvas.c" "$here/source/json.c" "$here/source/vault.c"
build qrscan "-DQR_SAMPLE=\"$here/tests/qr-sample.pgm\"" "-DSYNC_ROOT=\"$work/sync\"" "$here/tests/qrscan_test.c" "$here/source/qrscan.c" "$here/source/quirc.c" "$here/source/sync.c" "$here/source/link.c" "$here/source/platform.c" "$here/source/noise.c" "$here/source/sha256.c" "$here/source/monocypher.c" "$here/source/text.c" "$here/source/ink.c" "$here/source/canvas.c" "$here/source/json.c" "$here/source/vault.c"
build update "-DDATA=\"$here/tests/update\"" "-DCONFIG=\"$here/../../src-tauri/tauri.conf.json\"" "$here/tests/update_test.c" "$here/source/update.c" "$here/source/json.c" "$here/source/text.c" "$here/source/monocypher.c" "$here/source/monocypher-ed25519.c"
