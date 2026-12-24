#!/usr/bin/env bash
# Use the built ARM64 APK, with no access to the release signing step's keys.
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
repo=$PWD
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
ln -s "$repo/apps" "$work/apps"
ln -s "$repo/web" "$work/web"
cd "$work"
package() { bash "$repo/.github/scripts/package-android.sh"; }
export ANDROID_KEY_ALIAS=rehearsal
ANDROID_KEYSTORE_PASSWORD=$(openssl rand -hex 24)
export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD="$ANDROID_KEYSTORE_PASSWORD"
for name in original replacement; do
  keytool -genkeypair -keystore "$name.jks" -alias "$ANDROID_KEY_ALIAS" \
    -storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD \
    -keyalg RSA -keysize 2048 -validity 30 -dname "CN=Tidelight Test"
done
# Pin the original DER certificate, independently of apksigner output.
ANDROID_SIGNER_SHA256=$(keytool -exportcert -keystore original.jks -alias "$ANDROID_KEY_ALIAS" \
  -storepass:env ANDROID_KEYSTORE_PASSWORD | sha256sum | cut -d' ' -f1)
export ANDROID_SIGNER_SHA256
export ANDROID_KEYSTORE_BASE64
ANDROID_KEYSTORE_BASE64=$(base64 -w0 replacement.jks)
if package > mismatch.log 2>&1; then
  echo "Unexpectedly accepted a different signing key" >&2
  exit 1
fi
grep -Fxq 'ValueError: Android signer certificate mismatch' mismatch.log
echo 'Rejected replacement certificate with the same subject and alias'
apk="dist/Tidelight-${VERSION:?}-android-arm64.apk"
test ! -e "$apk"
if (unset ANDROID_KEYSTORE_BASE64 ANDROID_KEY_ALIAS ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD; package) > missing.log 2>&1; then
  echo "Unexpectedly created a preview with a pinned certificate" >&2
  exit 1
fi
grep -Fxq 'Pinned Android signer requires the release keystore' missing.log
test -z "$(find dist -name '*.apk' -print -quit)"
ANDROID_KEYSTORE_BASE64=$(base64 -w0 original.jks)
package
test -s "$apk"
