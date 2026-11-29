#!/bin/sh
# Builds and runs the 3DS page-reader tests on a computer (Linux, with gcc), with the address and
# undefined-behaviour checkers on, so a read past the end of a line shows up here.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/pages"
gcc -std=gnu11 -Wall -Wextra -Werror -fsanitize=address,undefined -g \
  -I"$here/include" "-DPAGES_ROOT=\"$work/pages\"" \
  "$here/tests/page_test.c" "$here/source/page.c" -o "$work/page_test"
"$work/page_test"
