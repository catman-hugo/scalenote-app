# ScaleNote for the 3DS

A small, separate app in C for the 3DS family (New 2DS XL, older 3DS), for reading and writing on pages when the laptop is out of charge. The plan is in [docs/v0.9.0-plan.md](../../docs/v0.9.0-plan.md).

## Building

GitHub builds it with the rest of the app (the "3DS" job in `.github/workflows/build.yml`), in devkitPro's `devkitpro/devkitarm` container. To build it yourself, install devkitPro's tools with the `3ds-dev` group, then run `make` in this folder. The result is `ScaleNote.3dsx`, which the Homebrew Launcher opens.

Every sentence the app shows is in `include/strings.h`.
