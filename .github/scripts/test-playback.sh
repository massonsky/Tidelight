#!/usr/bin/env bash
# Run via dbus-run-session. Never connect the test to a user's audio server.
set -euo pipefail
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
unset DISPLAY WAYLAND_DISPLAY PIPEWIRE_REMOTE
export PULSE_SERVER="unix:$XDG_RUNTIME_DIR/pulse/native"
export PIPEWIRE_RUNTIME_DIR="$XDG_RUNTIME_DIR"
export XDG_STATE_HOME="$XDG_RUNTIME_DIR/state"
pids=()
cleanup() {
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait || true
  fi
  rm -rf -- "$XDG_RUNTIME_DIR"
}
trap cleanup EXIT

# Compile before starting the finite tone, including on cold caches.
cargo test --locked --manifest-path src-tauri/Cargo.toml --no-run
pipewire & pids+=("$!")
wireplumber & pids+=("$!")
pipewire-pulse & pids+=("$!")
for i in {1..100}; do
  if pactl info >/dev/null 2>&1; then break; fi
  sleep .1
done
pactl load-module module-null-sink sink_name=tidelight
pactl set-default-sink tidelight
python3 - "$XDG_RUNTIME_DIR/tone.wav" <<'PY'
import math, struct, sys, wave
with wave.open(sys.argv[1], 'wb') as tone:
    tone.setparams((1, 2, 48000, 0, 'NONE', ''))
    second = b''.join(struct.pack('<h', int(12000 * math.sin(2 * math.pi * 900 * i / 48000)))
                      for i in range(48000))
    tone.writeframes(second * 30)
PY
paplay --device=tidelight "$XDG_RUNTIME_DIR/tone.wav" &
player=$!
pids+=("$player")
for i in {1..100}; do
  if [[ -n "$(pactl list short sink-inputs)" ]]; then break; fi
  sleep .1
done
sleep 1
TIDELIGHT_TEST_PID="$player" cargo test --locked --manifest-path src-tauri/Cargo.toml \
  volume::platform::tests::read_live_application_volume -- --ignored --exact
cargo test --locked --manifest-path src-tauri/Cargo.toml audio::tests::playback -- --ignored --exact
