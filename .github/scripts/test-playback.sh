#!/usr/bin/env bash
# Run via dbus-run-session. Never connect the test to a user's audio server.
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY PIPEWIRE_REMOTE PIPEWIRE_CONFIG_DIR PIPEWIRE_CONFIG_NAME
unset PULSE_SINK PULSE_SOURCE PULSE_CLIENTCONFIG
tests=(cargo test --locked --manifest-path src-tauri/Cargo.toml)
"${tests[@]}" --no-run
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d /tmp/tidelight-audio.XXXXXXXX)
export PULSE_SERVER="unix:$XDG_RUNTIME_DIR/pulse/native"
export PULSE_COOKIE="$XDG_RUNTIME_DIR/cookie"
export PIPEWIRE_RUNTIME_DIR="$XDG_RUNTIME_DIR"
export DBUS_SYSTEM_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/no-system-bus"
export XDG_STATE_HOME="$XDG_RUNTIME_DIR/state" XDG_CONFIG_HOME="$XDG_RUNTIME_DIR/config"
export XDG_CACHE_HOME="$XDG_RUNTIME_DIR/cache"
pids=()
cleanup() {
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait || true
  fi
  rm -rf -- "$XDG_RUNTIME_DIR"
}
trap cleanup EXIT

# Only load routing policy. Do not enumerate ALSA or Bluetooth hardware.
if wireplumber --help | grep -q -- '--profile'; then
  policy=(-p policy)
elif [[ -f /usr/share/wireplumber/policy.conf ]]; then
  policy=(-c policy.conf)
  # In 0.4 policy.conf only loads the default-nodes API. Add the two
  # providers from main.lua without loading its hardware monitors.
  export WIREPLUMBER_CONFIG_DIR="$XDG_CONFIG_HOME/wireplumber"
  mkdir -p "$WIREPLUMBER_CONFIG_DIR"
  cp -r /usr/share/wireplumber/{policy.conf,policy.lua.d} "$WIREPLUMBER_CONFIG_DIR/"
  cat > "$WIREPLUMBER_CONFIG_DIR/policy.lua.d/80-test-defaults.lua" <<'EOF'
load_module("metadata")
load_module("default-nodes", { ["use-persistent-storage"] = false })
EOF
else
  echo "WirePlumber policy profile unavailable" >&2
  exit 1
fi
ffmpeg -nostdin -loglevel error -stream_loop 40 -i /usr/share/sounds/alsa/Noise.wav \
  -t 45 -af volume=10dB "$XDG_RUNTIME_DIR/noise.wav"
pipewire & pids+=("$!")
for i in {1..100}; do
  [[ -S "$XDG_RUNTIME_DIR/pipewire-0" ]] && break
  sleep .1
done
[[ -S "$XDG_RUNTIME_DIR/pipewire-0" ]]
wireplumber "${policy[@]}" & pids+=("$!")
pipewire-pulse & pids+=("$!")
for i in {1..100}; do
  if pactl info >/dev/null 2>&1; then break; fi
  sleep .1
done
[[ -S "$XDG_RUNTIME_DIR/pulse/native" ]]
pactl load-module module-null-sink sink_name=tidelight
for i in {1..100}; do
  [[ "$(pactl list short sinks | cut -f2)" == tidelight ]] && break
  sleep .1
done
[[ "$(pactl list short sinks | cut -f2)" == tidelight ]]
[[ -z "$(pactl list short sink-inputs)" ]]
# A visible sink can precede the policy service's default-node selection.
for i in {1..100}; do
  [[ "$(pactl get-default-sink)" == tidelight ]] && break
  if (( i == 20 )); then pactl set-default-sink tidelight; fi
  sleep .1
done
[[ "$(pactl get-default-sink)" == tidelight ]]
pactl set-sink-volume tidelight 100%
initial=$(pactl get-sink-volume tidelight)
paplay --device=tidelight --client-name=TidelightTarget "$XDG_RUNTIME_DIR/noise.wav" &
export TIDELIGHT_TEST_PID=$!
pids+=("$TIDELIGHT_TEST_PID")
pacat --playback --device=tidelight --client-name=TidelightControl < /dev/zero &
export TIDELIGHT_CONTROL_PID=$!
pids+=("$TIDELIGHT_CONTROL_PID")
for i in {1..100}; do
  [[ "$(pactl list short sink-inputs | wc -l)" == 2 ]] && break
  sleep .1
done
[[ "$(pactl list short sink-inputs | wc -l)" == 2 ]]
# Cargo exits successfully if a renamed test no longer matches the filter.
run_fixture() {
  "${tests[@]}" "$1" -- --ignored --exact --color never | tee "$XDG_RUNTIME_DIR/result"
  grep -Fq 'test result: ok. 1 passed' "$XDG_RUNTIME_DIR/result"
}
run_fixture volume::platform::tests::read_live_application_volume
[[ "$(pactl get-sink-volume tidelight)" == "$initial" ]]
export TIDELIGHT_TEST_CATALOG="$XDG_RUNTIME_DIR/first.json"
run_fixture audio::tests::playback

# Restart only our sample producer. Keep the unrelated silent client alive.
export TIDELIGHT_OLD_PID="$TIDELIGHT_TEST_PID"
kill "$TIDELIGHT_TEST_PID"
wait "$TIDELIGHT_TEST_PID" || true
for i in "${!pids[@]}"; do
  if [[ ${pids[i]} == "$TIDELIGHT_TEST_PID" ]]; then unset 'pids[i]'; fi
done
paplay --device=tidelight --client-name=TidelightTarget "$XDG_RUNTIME_DIR/noise.wav" &
export TIDELIGHT_TEST_PID=$!
pids+=("$TIDELIGHT_TEST_PID")
for i in {1..100}; do
  [[ "$(pactl list short sink-inputs | wc -l)" == 2 ]] && break
  sleep .1
done
export TIDELIGHT_TEST_CATALOG="$XDG_RUNTIME_DIR/second.json"
run_fixture audio::tests::playback
node --test tests/capture-recovery.test.cjs
