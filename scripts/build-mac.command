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
# CI=true: no Finder window pops up to arrange the dmg.
CI=true bun x tauri build --bundles app,dmg
mkdir -p release
cp src-tauri/target/release/bundle/dmg/Viva_*.dmg release/
echo
echo "Done:"
ls -lh release/*.dmg
echo "First start: right-click the app, Open. It is not signed with a paid Apple account."
