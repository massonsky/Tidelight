#!/usr/bin/env bash
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
export TIDELIGHT_TEST_SPEECH="${TIDELIGHT_TEST_SPEECH:-/usr/share/sounds/alsa/Front_Center.wav}"
[[ -s "$TIDELIGHT_TEST_SPEECH" ]] || { echo "Missing ALSA Front_Center.wav fixture" >&2; exit 1; }
ffmpeg -version
ffprobe -version

# Require the named tests. A platform cfg that excludes one must fail CI.
log=$(mktemp)
trap 'rm -f "$log"' EXIT
cargo test --manifest-path src-tauri/Cargo.toml --locked \
  -- video::tests::containers_and_cancellation video::sync:: \
  --ignored --test-threads=1 --color never --format pretty --show-output 2>&1 | tee "$log"
for case in tests::containers_and_cancellation sync::supported_audio_inputs \
            sync::minute_of_hd_speech sync::three_minute_hd_export; do
  grep -Fq "test video::$case ... ok" "$log" || { echo "Missing passing test $case" >&2; exit 1; }
done
