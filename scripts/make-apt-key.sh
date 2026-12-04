#!/bin/sh
# Run once, by the owner, on their own Linux computer: makes the key that signs the update source.
# The private key goes into a file to paste into GitHub, never into the repository.
set -eu
out="${1:-$HOME/scalenote-apt-key.asc}"
if [ -e "$out" ]; then echo "$out already exists; nothing was changed."; exit 1; fi
GNUPGHOME=$(mktemp -d)
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
umask 077
gpg --batch --quiet --passphrase '' --quick-gen-key "ScaleNote update source" rsa4096 sign never
gpg --batch --armor --export-secret-keys > "$out"
gpg --batch --fingerprint
echo "Private key written to $out"
echo "1. Add its whole text as the repository secret APT_SIGNING_KEY."
echo "2. Keep a copy somewhere safe, then delete the file."
