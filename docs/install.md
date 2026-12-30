# Installing ScaleNote

Every file of a release, and the steps for each system.

Download from the newest release on the [Releases page](https://github.com/catman-hugo/scalenote-app/releases), under Assets. If unsure: Windows `-setup.exe`, Linux `.AppImage` (or the `.deb` for the update manager), Android `.apk`. In the names below, `*` stands for the version number.

## All the files

| System | File | What it is |
|---|---|---|
| Windows 10 and 11 | `ScaleNote_*_x64-setup.exe` (**recommended**) | Installs for your account only, so installing and updating need no administrator. |
| Windows | `ScaleNote_*_x64_en-US.msi` | Installs for everyone on the computer, so installing and every update ask for an administrator. Meant for managed computers. |
| Windows | `ScaleNote_*_x64-portable.zip` | Nothing is installed: unzip and run `scalenote.exe`. Does not update itself. |
| Any Linux | `ScaleNote_*_amd64.AppImage` (**recommended**) | One file. Updates itself inside the app with no password. |
| Ubuntu, Linux Mint, Debian | `ScaleNote_*_amd64.deb` | Installed system-wide. Can update through the update manager; updating asks for your password. |
| Fedora and similar | `ScaleNote-*.x86_64.rpm` | Installed system-wide; updating asks for your password. |
| Android | `ScaleNote_*_arm64.apk` | The app for phones and tablets. |
| 3DS with homebrew | `ScaleNote_*_3ds.3dsx` | Started from the Homebrew Launcher. |
| 3DS with homebrew | `ScaleNote_*_3ds.cia` | Installed to the Home Menu. |
| Linux home server | `scalenote-server_*_linux-x86_64.tar.gz` | Sync only, with no window. See [docs/home-server.md](home-server.md). |
| (used by the app) | `latest.json` | How the app finds and checks updates. Not something to download. |

Use one kind per computer. To change kind: back up your notes, uninstall the old one without removing app data, then install the new one.

## Windows

Open the `-setup.exe` and follow the installer. Windows may warn about an unknown publisher, because the Windows files are not code-signed: choose "More info", then "Run anyway".

## Linux: AppImage

In the file's Properties, allow running it as a program, then open it. It offers to add itself to the app menu. If it says that `fusermount` is missing, install the package `fuse3`.

## Linux: `.deb` with updates in the update manager

For Ubuntu, Linux Mint and Debian on x86_64, from version 0.8.5. Either way below adds ScaleNote's update source, so new versions are listed in the update manager with your other updates.

### Option 1: install the downloaded file

1. **Download** the `.deb` from the [Releases page](https://github.com/catman-hugo/scalenote-app/releases).
2. **Open a terminal** (Ctrl+Alt+T).
3. **Install** it. This also adds the update source:
   ```
   sudo apt install ~/Downloads/ScaleNote_*_amd64.deb
   ```
   Keep only one ScaleNote `.deb` in Downloads, or type the full file name.
4. **Open** ScaleNote from the app menu.

### Option 2: add the update source first

1. **Add the source.** If `curl` or `gpg` is not found, first run `sudo apt install curl gnupg`.

   Download the signing key:
   ```
   sudo curl -fsSLo /usr/share/keyrings/scalenote.gpg https://raw.githubusercontent.com/catman-hugo/scalenote-app/apt/scalenote.gpg
   ```
   Register the source:
   ```
   printf 'Types: deb\nURIs: https://raw.githubusercontent.com/catman-hugo/scalenote-app/apt/\nSuites: ./\nArchitectures: amd64\nSigned-By: /usr/share/keyrings/scalenote.gpg\n' | sudo tee /etc/apt/sources.list.d/scalenote.sources
   ```
2. **Install** the package:
   ```
   sudo apt update && sudo apt install scale-note
   ```
3. **Open** ScaleNote from the app menu.

**Updating:** open the update manager and install as usual, or run `sudo apt update && sudo apt upgrade`.

**Removing:** `sudo apt remove scale-note`. Your notes stay.

## Fedora, Android and 3DS

- **Fedora:** open the `.rpm` with the software installer, or run `sudo dnf install ./file.rpm`.
- **Android:** open the `.apk` on the device and allow installing from this source.
- **3DS:** put the `.3dsx` in `3ds/` on the SD card, or install the `.cia` with a CIA installer. Notes go in `3ds/ScaleNote/vault/`.

The [setup guide](setup-guide.md) covers syncing your devices, a home server, the app lock and backups.
