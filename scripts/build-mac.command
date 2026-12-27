#!/bin/bash
# Build the Mac app (Apple silicon). Double-click, or: bash scripts/build-mac.command
# The dmg ends up in release/. Needs bun, Rust, Python 3 and the Xcode Command Line Tools.
set -eo pipefail
cd "$(dirname "$0")/.."
# A double-clicked script gets a minimal PATH.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.cargo/bin:$HOME/.bun/bin"
for tool in bun cargo python3; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool"; exit 1; }
done
xcode-select -p >/dev/null 2>&1 || { echo "Missing: Xcode Command Line Tools. Run: xcode-select --install"; exit 1; }

bun install --frozen-lockfile
bun run lint
bun run test
# Updates are only accepted when signed with this key. Without it the app still builds, but not the update files.
KEY="$HOME/.viva-signing/updater.key"
if [ -f "$KEY" ]; then
  export TAURI_SIGNING_PRIVATE_KEY="$KEY"
  EXTRA=()
else
  echo "No $KEY: building without update files."
  EXTRA=(--config '{"bundle":{"createUpdaterArtifacts":false}}')
fi
export RUSTC_WRAPPER="$PWD/scripts/rustc-no-paths.sh"
# CI=true: no Finder window pops up to arrange the dmg.
CI=true bun x tauri build --bundles app,dmg ${EXTRA[@]+"${EXTRA[@]}"}
if grep -qF "$HOME" src-tauri/target/release/bundle/macos/Viva.app/Contents/MacOS/Viva; then
  echo "The app contains the path $HOME. Not copied to release/."; exit 1
fi
mkdir -p release
VERSION=$(python3 -c "import json; print(json.load(open('src-tauri/tauri.conf.json'))['version'])")
cp "src-tauri/target/release/bundle/dmg/Viva_${VERSION}_aarch64.dmg" release/
if [ -f "$KEY" ]; then
  # What the updater downloads, and its signature.
  cp src-tauri/target/release/bundle/macos/Viva.app.tar.gz "release/Viva_${VERSION}_aarch64.app.tar.gz"
  cp src-tauri/target/release/bundle/macos/Viva.app.tar.gz.sig "release/Viva_${VERSION}_aarch64.app.tar.gz.sig"
fi
echo
echo "Done:"
ls -lh release/
echo "First start: open it once, then System Settings, Privacy & Security, Open Anyway. It is not signed with a paid Apple account."
