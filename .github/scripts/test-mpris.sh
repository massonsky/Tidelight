#!/usr/bin/env bash
# Never attach a player or send commands to the desktop's session bus.
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY SESSION_MANAGER DBUS_SESSION_BUS_ADDRESS
tests=(cargo test --locked --manifest-path src-tauri/Cargo.toml)
"${tests[@]}" --no-run
work=$(mktemp -d /tmp/tidelight-mpris.XXXXXXXX)
pids=()
cleanup() {
  local status=$?
  if (( ${#pids[@]} )); then
    kill "${pids[@]}" 2>/dev/null || true
    wait || true
  fi
  if (( status != 0 )) && [[ -f "$work/player.log" ]]; then tail -12 "$work/player.log" >&2; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
export XDG_RUNTIME_DIR="$work" DBUS_SYSTEM_BUS_ADDRESS="unix:path=$work/no-system-bus"
export DBUS_SESSION_BUS_ADDRESS="unix:path=$work/bus"
for id in 1 2; do
  ffmpeg -nostdin -loglevel error -stream_loop 45 -i /usr/share/sounds/alsa/Front_Center.wav \
    -i src-tauri/icons/128x128.png -t 60 -map 0:a -map 1:v -c:a flac -c:v copy \
    -disposition:v attached_pic -metadata title="Проверка" -metadata artist="Tidelight" \
    -metadata album="MPRIS regression" -metadata track="$id" "$work/test $id.flac"
done
dbus-daemon --session --nofork --address="$DBUS_SESSION_BUS_ADDRESS" &
pids+=("$!")
for i in {1..100}; do
  [[ -S "$work/bus" ]] && break
  sleep .05
done
[[ -S "$work/bus" ]]
env -i PATH="$PATH" HOME="$work" LANG=C.UTF-8 XDG_RUNTIME_DIR="$work" \
  DBUS_SESSION_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS" DBUS_SYSTEM_BUS_ADDRESS="$DBUS_SYSTEM_BUS_ADDRESS" \
  PULSE_SERVER="unix:$work/no-audio" PIPEWIRE_RUNTIME_DIR="$work" \
  vlc --ignore-config -I dummy --extraintf=dbus --no-video --aout=dummy,none \
  --no-interact --no-one-instance --no-media-library --no-metadata-network-access \
  --no-random --no-repeat --no-loop "$work/test 1.flac" "$work/test 2.flac" >"$work/player.log" 2>&1 &
export TIDELIGHT_VLC_PID=$!
pids+=("$TIDELIGHT_VLC_PID")
"${tests[@]}" media::platform::tests::vlc_session -- --exact --ignored --nocapture --color never | tee "$work/test.log"
grep -Fq 'test result: ok. 1 passed' "$work/test.log"
test -s "$work/snapshots.json"
TIDELIGHT_MPRIS_SNAPSHOTS="$work/snapshots.json" node --test --test-isolation=none tests/lyrics.test.cjs
