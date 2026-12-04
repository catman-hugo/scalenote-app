#!/bin/sh
# Writes the public half of APT_SIGNING_KEY to the file given. The private key is only read into
# a temporary folder that is removed again.
set -eu
out="$1"
GNUPGHOME=$(mktemp -d)
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
printf '%s\n' "$APT_SIGNING_KEY" | gpg --batch --quiet --import
gpg --batch --export > "$out"
test -s "$out"
