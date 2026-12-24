#!/usr/bin/env bash
# Exercise the release signer, feed generator and Tauri downloader without installation.
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS TAURI_SIGNING_PRIVATE_KEY \
  TAURI_SIGNING_PRIVATE_KEY_PATH TAURI_SIGNING_PRIVATE_KEY_PASSWORD TIDELIGHT_UPDATE_PUBLIC_KEY
if [[ ${GITHUB_ACTIONS:-} == true && $# != 4 ]]; then
  echo 'CI requires all four desktop packages' >&2
  exit 1
fi
server=''
root=$PWD
test -f src-tauri/Cargo.toml
signer=(cargo tauri)
if [[ -n ${TIDELIGHT_TEST_CLI:-} ]]; then signer=("$TIDELIGHT_TEST_CLI"); fi
cargo build --locked --manifest-path .github/scripts/updater/Cargo.toml
feed="$root/.github/scripts/updater/target/debug/tidelight-feed"
work=$(mktemp -d)
cleanup() {
  if [[ -n ${server:-} ]]; then
    kill "$server" 2>/dev/null || true
    wait "$server" 2>/dev/null || true
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
work=$(realpath "$work")
mkdir "$work/public"
# Only the numeric version is used in this temporary stable feed.
VERSION=${VERSION:-0.1.0}
export VERSION=${VERSION%%[-+]*}
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
prefix="Tidelight-$VERSION"
cp "${1:?expected a Debian package}" "$work/public/$prefix-linux-x64.deb"
shift
for suffix in windows-x64.exe macos-x64.app.tar.gz macos-arm64.app.tar.gz; do
  if (( $# )); then
    cp "$1" "$work/public/$prefix-$suffix"
    shift
  else
    echo "Using a test payload for $suffix" >&2
    printf 'Tidelight test payload %s\n' "$suffix" > "$work/public/$prefix-$suffix"
  fi
done
(
  cd "$work/public"
  umask 077
  "${signer[@]}" signer generate --ci --password '' --write-keys "$work/key" >/dev/null
  for file in "$prefix"-*; do
    TAURI_SIGNING_PRIVATE_KEY="$(cat "$work/key")" TAURI_SIGNING_PRIVATE_KEY_PASSWORD='' \
      "${signer[@]}" signer sign "$file" >/dev/null
  done
  export TIDELIGHT_UPDATE_PUBLIC_KEY="$(cat "$work/key.pub")"
  "$feed"
)
# Serve only public fixtures, never the key directory or the checkout.
python3 - "$work/public" "$work/port" <<'PY' &
import functools, http.server, pathlib, sys
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=sys.argv[1])
with http.server.HTTPServer(("127.0.0.1", 0), handler) as server:
    pathlib.Path(sys.argv[2]).write_text(str(server.server_port))
    server.serve_forever()
PY
server=$!
for i in {1..100}; do
  [[ -s "$work/port" ]] && break
  sleep .05
done
test -s "$work/port"
TIDELIGHT_TEST_PORT="$(cat "$work/port")" TIDELIGHT_TEST_PUBLIC="$(cat "$work/key.pub")" \
  cargo test --locked --manifest-path src-tauri/Cargo.toml updates::rehearsal::signed_feed \
    -- --ignored --exact --color never | tee "$work/result"
grep -Fq 'test result: ok. 1 passed' "$work/result"
