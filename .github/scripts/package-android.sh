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
  if [[ -n "${ANDROID_SIGNER_SHA256:-}" ]]; then
    echo "Pinned Android signer requires the release keystore" >&2
    exit 1
  fi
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
unset ANDROID_KEYSTORE_BASE64
mkdir -p dist
apk="$work/Tidelight-${VERSION:?}-android-arm64${suffix}.apk"
"$tools/zipalign" -P 16 4 "$input" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$store" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --v4-signing-enabled false --out "$apk" "$work/aligned.apk"
unset ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD ANDROID_KEY_ALIAS
"$tools/zipalign" -c -P 16 4 "$apk"
"$tools/aapt" dump badging "$apk" > "$work/manifest"
grep -F "versionName='$VERSION'" "$work/manifest"
grep -Fx "native-code: 'arm64-v8a'" "$work/manifest"
python3 "$(dirname "$0")/check-android.py" "$apk"
unzip -p "$apk" lib/arm64-v8a/libtidelight_mobile.so > "$work/libtidelight_mobile.so"
node "$(dirname "$0")/check-web-assets.cjs" --android "$work/libtidelight_mobile.so"
# The wallpaper and dream WebViews load raw assets, independently of the Tauri webview.
for file in web/*.js web/*.css web/*.html; do
  unzip -p "$apk" "assets/${file##*/}" | cmp - "$file"
done
mv "$apk" "dist/${apk##*/}"
