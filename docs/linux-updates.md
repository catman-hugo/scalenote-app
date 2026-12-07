# Updates through the system's update program (.deb)

The `.deb` can add ScaleNote's own update source, so new versions are listed in the system's update program (Update Manager and the like) next to everything else. The release workflow publishes that source on the `apt` branch of this repository. It costs nothing.

## Setting it up (once)

1. On a Linux computer, in a copy of this repository: `scripts/make-apt-key.sh`
2. On GitHub: Settings, Secrets and variables, Actions, New repository secret. Name `APT_SIGNING_KEY`, value: the whole text of the file the script made.
3. Keep a copy of the file somewhere safe and delete the original.
4. The next release builds a `.deb` that adds the source, and publishes the source.

Until the secret exists, releases are built as before.

## For users

Update to (or install) a `.deb` made after the setup once, as before. Later versions appear in the update program.

Installing system packages needs the administrator password, unless automatic updates are switched on in the update program (that setting covers all updates, not only ScaleNote). ScaleNote does not add a rule that skips the password: it would let any program install anything as administrator. For updates with no password at all, use the AppImage.

## If the key is lost

Make a new one and replace the secret. People with the `.deb` then have to download and install the newest `.deb` once, which brings the new public key.

## To remove the source

Delete `/etc/apt/sources.list.d/scalenote.sources`. A later `.deb` adds it again.
