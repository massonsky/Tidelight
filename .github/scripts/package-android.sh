#!/usr/bin/env bash
set -euo pipefail
tools="$ANDROID_HOME/build-tools/36.0.0"
input=apps/android/src-tauri/gen/android/app/build/outputs/apk/arm64/release/app-arm64-release-unsigned.apk
test -s "$input"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
store="$work/signing.jks"
suffix=""
if [[ -z "${ANDROID_KEYSTORE_BASE64:-}${ANDROID_KEY_ALIAS:-}${ANDROID_KEYSTORE_PASSWORD:-}${ANDROID_KEY_PASSWORD:-}" ]]; then
  suffix="-preview"
  export ANDROID_KEY_ALIAS=preview
  export ANDROID_KEYSTORE_PASSWORD="$(openssl rand -hex 24)"
  export ANDROID_KEY_PASSWORD="$ANDROID_KEYSTORE_PASSWORD"
  keytool -genkeypair -keystore "$store" -alias "$ANDROID_KEY_ALIAS" \
    -storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD \
    -keyalg RSA -keysize 2048 -validity 3650 -dname 'CN=Tidelight Preview'
else
  : "${ANDROID_KEYSTORE_BASE64:?}" "${ANDROID_KEY_ALIAS:?}" "${ANDROID_KEYSTORE_PASSWORD:?}" "${ANDROID_KEY_PASSWORD:?}"
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$store"
fi
mkdir -p dist
apk="dist/Tidelight-${VERSION:?}-android-arm64${suffix}.apk"
"$tools/zipalign" -P 16 4 "$input" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$store" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --v4-signing-enabled false --out "$apk" "$work/aligned.apk"
"$tools/apksigner" verify "$apk"
"$tools/zipalign" -c -P 16 4 "$apk"
"$tools/aapt" dump badging "$apk" > "$work/manifest"
grep -F "versionName='$VERSION'" "$work/manifest"
grep -Fx "native-code: 'arm64-v8a'" "$work/manifest"
unzip -p "$apk" assets/frame-budget.js | cmp - web/frame-budget.js
