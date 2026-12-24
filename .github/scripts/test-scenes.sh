#!/usr/bin/env bash
# UI export -> native desktop writer -> Android stream reader -> UI import.
set -euo pipefail
unset DISPLAY WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export TIDELIGHT_SCENE_TEST="$work"
node --test --test-isolation=none --test-name-pattern='studio imports' tests/studio.test.cjs
test -s "$work/input.json"
cargo test --locked --manifest-path src-tauri/Cargo.toml scene_file::tests::exchange \
  -- --ignored --exact --color never | tee "$work/result"
grep -Fq 'test result: ok. 1 passed' "$work/result"
javac -J-Djava.awt.headless=true -d "$work" tests/PresetDocumentTest.java \
  apps/android/src-tauri/gen/android/app/src/main/java/app/tidelight/mobile/Utf8Document.java
files=("$work/Загрузки/"*.tidelight)
[[ ${#files[@]} == 1 && -s ${files[0]} ]]
java -Djava.awt.headless=true -cp "$work" app.tidelight.mobile.PresetDocumentTest "${files[0]}" "$work/read.json" "$work/read.lrc"
TIDELIGHT_LRC_DOCUMENT="$work/read.lrc" node --test --test-isolation=none --test-name-pattern='Android LRC stream' tests/lyrics.test.cjs
cmp "$work/input.json" "$work/read.json"
node --test --test-isolation=none --test-name-pattern='studio imports' tests/studio.test.cjs
