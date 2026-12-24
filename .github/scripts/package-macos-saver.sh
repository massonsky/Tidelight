#!/usr/bin/env bash
# Run on a macOS host with the Metal compiler. No installation or preview.
set -euo pipefail
case "${1:?macos-arm64 or macos-x64}" in
  macos-arm64) arch=arm64 ;;
  macos-x64) arch=x86_64 ;;
  *) exit 2 ;;
esac
[[ $(uname -s) == Darwin ]]
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
src=apps/macos-saver
bundle="$work/Tidelight.saver"
contents="$bundle/Contents"
info="$contents/Info.plist"
binary="$contents/MacOS/Tidelight"
mkdir -p "$contents/MacOS" "$contents/Resources" dist
cp "$src/Info.plist" "$info"
plutil -replace CFBundleShortVersionString -string "${VERSION:?}" "$info"
plutil -replace CFBundleVersion -string "${GITHUB_RUN_NUMBER:-1}" "$info"
plutil -lint "$info"
minimum=$(plutil -extract LSMinimumSystemVersion raw "$info")
[[ $(plutil -extract NSPrincipalClass raw "$info") == TidelightView ]]
[[ $(plutil -extract CFBundleExecutable raw "$info") == Tidelight ]]
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
cargo run --locked --manifest-path crates/tidelight-renderer/Cargo.toml \
  --example saver_metal > "$work/Scenes.metal"
# Xcode 16 includes Metal. Newer versions may install it separately.
if [[ -d /Applications/Xcode_16.4.app/Contents/Developer && -z ${DEVELOPER_DIR:-} ]]; then
  export DEVELOPER_DIR=/Applications/Xcode_16.4.app/Contents/Developer
fi
xcrun -sdk macosx metal -mmacosx-version-min="$minimum" -c "$work/Scenes.metal" -o "$work/Scenes.air"
xcrun -sdk macosx metallib "$work/Scenes.air" -o "$contents/Resources/Scenes.metallib"
test -s "$contents/Resources/Scenes.metallib"
xcrun -sdk macosx clang -arch "$arch" -mmacosx-version-min="$minimum" \
  -Wall -O2 -fobjc-arc -bundle "$src/TidelightView.m" -o "$binary" \
  -framework Cocoa -framework ScreenSaver -framework QuartzCore -framework Metal -framework MetalKit
lipo "$binary" -verify_arch "$arch"
nm -gU "$binary" | grep -F 'OBJC_CLASS_$_TidelightView'
for framework in ScreenSaver Metal MetalKit; do
  otool -L "$binary" | grep -F "/$framework.framework/"
done
codesign --force --sign - "$bundle"
codesign --verify --strict "$bundle"
zip="dist/Tidelight-$VERSION-$1-saver.zip"
ditto -c -k --norsrc --keepParent "$bundle" "$zip"
ditto -x -k "$zip" "$work/check"
codesign --verify --strict "$work/check/Tidelight.saver"
cmp "$binary" "$work/check/Tidelight.saver/Contents/MacOS/Tidelight"
