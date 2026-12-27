#!/bin/bash
# Build the Android app on a Mac. Double-click, or: bash scripts/build-android.command
# The APK ends up in release/. Needs bun, Rust (rustup) and Python 3.
#
# Java and the Android tools are downloaded once (1.4 GB) into ~/.viva-android, together with the
# libraries Gradle fetches. Nothing else on the Mac is touched, and the folder can be deleted at any time.
#   --clean   delete that folder after the build
set -eo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.cargo/bin:$HOME/.bun/bin"
for tool in bun cargo rustup python3; do
  command -v "$tool" >/dev/null || { echo "Missing: $tool"; exit 1; }
done

TOOLS="$HOME/.viva-android"
PLATFORM=37.0
BUILD_TOOLS=36.0.0
NDK=27.3.13750724
export JAVA_HOME="$TOOLS/jdk/Contents/Home" ANDROID_HOME="$TOOLS/sdk" GRADLE_USER_HOME="$TOOLS/gradle"
export NDK_HOME="$ANDROID_HOME/ndk/$NDK"
# Kept apart from the Mac build, so that it can be deleted afterwards.
export CARGO_TARGET_DIR="$TOOLS/target"

FREE=$(df -g "$HOME" | awk 'NR==2 {print $4}')
NEED=4; [ -d "$NDK_HOME" ] || NEED=8
[ "$FREE" -ge "$NEED" ] || { echo "Only $FREE GB free. This build needs $NEED GB."; exit 1; }

if [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "Downloading Java..."
  mkdir -p "$TOOLS/jdk"
  curl -fL# "https://api.adoptium.net/v3/binary/latest/17/ga/mac/aarch64/jdk/hotspot/normal/eclipse" | tar xz -C "$TOOLS/jdk" --strip-components 1
fi
MANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$MANAGER" ]; then
  echo "Downloading the Android tools..."
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  curl -fL# -o "$TOOLS/tools.zip" https://dl.google.com/android/repository/commandlinetools-mac_arm64-17093898_latest.zip
  unzip -q "$TOOLS/tools.zip" -d "$TOOLS/unpacked"
  mv "$TOOLS/unpacked/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
  rm -r "$TOOLS/unpacked" "$TOOLS/tools.zip"
fi
if [ ! -f "$NDK_HOME/source.properties" ] || [ ! -d "$ANDROID_HOME/platforms/android-$PLATFORM" ]; then
  # Asks to accept Google's license the first time.
  "$MANAGER" --sdk_root="$ANDROID_HOME" "platform-tools" "platforms;android-$PLATFORM" "build-tools;$BUILD_TOOLS" "ndk;$NDK"
fi
rustup target add aarch64-linux-android

bun install --frozen-lockfile
bun run lint
bun run test

# One-time setup of the Android project.
ANDROID=src-tauri/gen/android
[ -d "$ANDROID/app" ] || CI=true bun x tauri android init

# Our changes to the generated project. Repeating them does no harm.
MAIN="$ANDROID/app/src/main"
python3 - "$MAIN/AndroidManifest.xml" <<'PY'
import sys
path = sys.argv[1]
xml = open(path).read()
if 'ACCESS_LOCAL_NETWORK' not in xml:
    internet = '<uses-permission android:name="android.permission.INTERNET" />'
    if internet not in xml:
        sys.exit('The Android manifest looks different than expected; the network permission could not be added.')
    open(path, 'w').write(xml.replace(internet, internet + '\n    <uses-permission android:name="android.permission.ACCESS_LOCAL_NETWORK" />'))
PY
cp scripts/android/MainActivity.kt "$MAIN/java/app/viva/practice/MainActivity.kt"
cp -R src-tauri/icons/android/ "$MAIN/res/"

# The signing key. Phones only install a new version over the old one if both are signed with it, so
# a missing key is never replaced by a new one here.
KEYS="$HOME/.viva-signing"
[ -f "$KEYS/viva.keystore" ] && [ -f "$KEYS/password.txt" ] || { echo "The Android signing key is missing: $KEYS/viva.keystore and password.txt. Copy them from your backup."; exit 1; }

APKS="$ANDROID/app/build/outputs/apk/universal/release"
rm -f "$APKS"/*.apk
export RUSTC_WRAPPER="$PWD/scripts/rustc-no-paths.sh"
CI=true bun x tauri android build --apk --target aarch64
"$ANDROID/gradlew" --stop >/dev/null 2>&1 || true
VERSION=$(python3 -c "import json; print(json.load(open('src-tauri/tauri.conf.json'))['version'])")
OUT="release/Viva_${VERSION}.apk"
BT="$ANDROID_HOME/build-tools/$BUILD_TOOLS"
mkdir -p release
if unzip -p "$APKS"/*.apk | grep -qF "$HOME"; then
  echo "The app contains the path $HOME. Not copied to release/."; exit 1
fi
unzip -p "$APKS"/*.apk lib/arm64-v8a/libviva_lib.so >"$TOOLS/lib.so"
if "$NDK_HOME"/toolchains/llvm/prebuilt/*/bin/llvm-readelf -lW "$TOOLS/lib.so" | grep LOAD | grep -qv 0x4000; then
  echo "The library is not aligned for phones with 16 KB memory pages. Not copied to release/."; exit 1
fi
"$BT/zipalign" -f -P 16 4 "$APKS"/*.apk "$TOOLS/aligned.apk"
"$BT/apksigner" sign --ks "$KEYS/viva.keystore" --ks-key-alias viva --ks-pass "file:$KEYS/password.txt" --out "$OUT" "$TOOLS/aligned.apk"
"$BT/apksigner" verify "$OUT"

# Temporary build files.
rm -rf "$CARGO_TARGET_DIR" "$TOOLS/aligned.apk" "$TOOLS/lib.so" "$OUT.idsig" "$ANDROID/app/build" "$ANDROID/build" "$ANDROID/buildSrc/build"
[ "$1" = "--clean" ] && rm -rf "$TOOLS"
echo
echo "Done:"
ls -lh "$OUT"
[ ! -d "$TOOLS" ] || echo "The Android tools take $(du -sh "$TOOLS" | cut -f1) in $TOOLS. Delete that folder to free the space."
