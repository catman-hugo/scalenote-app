#!/bin/sh
# Makes the update source for the .deb: a "flat" apt repository (the package, its list and the
# signed summary in one folder). Usage: APT_SIGNING_KEY=... apt-repo.sh <built files> <out folder>
set -eu
built="$1"
out="$2"
mkdir -p "$out"
find "$built" -type f -name '*.deb' -exec cp {} "$out"/ \;
GNUPGHOME=$(mktemp -d)
export GNUPGHOME
trap 'rm -rf "$GNUPGHOME"' EXIT
printf '%s\n' "$APT_SIGNING_KEY" | gpg --batch --quiet --import
# The public key, for people who add the source by hand (README).
gpg --batch --export > "$out/scalenote.gpg"
cd "$out"
ls ./*.deb >/dev/null
apt-ftparchive packages . > Packages
gzip -9 -n -k -f Packages
apt-ftparchive -o APT::FTPArchive::Release::Origin=ScaleNote -o APT::FTPArchive::Release::Label=ScaleNote release . > ../Release.new
mv ../Release.new Release
gpg --batch --yes --clearsign -o InRelease Release
gpg --batch --yes --armor --detach-sign -o Release.gpg Release
