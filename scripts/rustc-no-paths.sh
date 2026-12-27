#!/bin/bash
# Cargo runs the compiler through this in the build scripts.
#
# Without the path prefix, the finished app contains the full paths of this computer, and with them the
# name of whoever built it. Newer Android phones have 16 KB memory pages and need the library aligned
# to them; Tauri sets its own flags for Android, which replace the ones in src-tauri/.cargo/config.toml.
android=()
case " $* " in *" aarch64-linux-android "*|*"--target=aarch64-linux-android "*) android=(-C link-arg=-Wl,-z,max-page-size=16384) ;; esac
exec "$@" --remap-path-prefix "$HOME=/build" ${android[@]+"${android[@]}"}
