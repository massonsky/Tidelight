#!/usr/bin/env bash
# Render both galleries from the same packets used to compare panorama edges.
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export TIDELIGHT_SCENE_ATLAS="$work/frames.rgba"
cargo test --manifest-path crates/tidelight-renderer/Cargo.toml --locked \
  --test renderer portrait_and_panorama -- --exact --ignored --nocapture
[[ $(wc -c < "$TIDELIGHT_SCENE_ATLAS") -eq $((12 * 2 * 400 * 200 * 4)) ]]
# Landscape and portrait have equal pixel counts and alternate in the raw stream.
gallery() {
  ffmpeg -nostdin -loglevel error -f rawvideo -pixel_format rgba -video_size "$1" \
    -i "$TIDELIGHT_SCENE_ATLAS" -vf "select='$2',tile=$3:padding=6:color=0x090e16" \
    -frames:v 1 -c:v libwebp -quality 95 "$work/$4"
}
gallery 400x200 'not(mod(n,2))' 3x4 scene-gallery.webp
gallery 200x400 'mod(n,2)' 6x2 scene-gallery-portrait.webp
cp "$work/"*.webp docs/media/
