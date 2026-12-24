#!/usr/bin/env bash
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
manifest=crates/tidelight-renderer/Cargo.toml
cargo run --locked --manifest-path "$manifest" --example saver_metal > "$work/Scenes.metal"
cc -std=c11 -Wall -Wextra -Werror apps/macos-saver/frames.c -lm -o "$work/frames"
"$work/frames" > "$work/frames.bin"
export TIDELIGHT_SAVER_PACKETS="$work/frames.bin"
cargo test --locked --manifest-path "$manifest" --test saver -- --ignored --nocapture
