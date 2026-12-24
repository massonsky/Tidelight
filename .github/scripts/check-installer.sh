#!/usr/bin/env bash
# Inspect package contents. Never install or start the application.
set -euo pipefail
platform=${1:?platform}
installer=${2:?installer}
test -s "$installer"
case "$platform" in
  linux-x64)
    [[ $(dpkg-deb -f "$installer" Package) == tidelight ]]
    [[ $(dpkg-deb -f "$installer" Version) == "${VERSION:?}" ]]
    [[ $(dpkg-deb -f "$installer" Architecture) == amd64 ]]
    dependencies=$(dpkg-deb -f "$installer" Depends)
    grep -Eq 'lib(ayatana-)?appindicator' <<< "$dependencies"
    for dependency in pulseaudio-utils libwebkit2gtk-4.1-0 libgtk-3-0; do
      grep -Fq "$dependency" <<< "$dependencies"
    done
    release=${TIDELIGHT_RELEASE_DIR:-src-tauri/target/release}
    node .github/scripts/check-web-assets.cjs tidelight
    python3 - "$installer" "$release/tidelight" <<'PYTHON'
import configparser, pathlib, subprocess, sys, tarfile

marker = b"__TAURI_BUNDLE_TYPE_VAR_"
binary = pathlib.Path(sys.argv[2]).read_bytes()
expected = binary.replace(marker + b"UNK", marker + b"DEB", 1)
if marker + b"DEB" not in expected or binary[:6] != b"\x7fELF\x02\x01" or binary[18:20] != b"\x3e\x00":
    raise SystemExit("Expected an x86-64 Tauri application")
required = {"usr/bin/tidelight", "usr/share/applications/Tidelight.desktop",
            "usr/share/icons/hicolor/128x128/apps/tidelight.png"}
seen = set()
with subprocess.Popen(["dpkg-deb", "--fsys-tarfile", sys.argv[1]], stdout=subprocess.PIPE) as proc:
    with tarfile.open(fileobj=proc.stdout, mode="r|") as archive:
        for entry in archive:
            name = str(pathlib.PurePosixPath(entry.name))
            if name not in required:
                continue
            if name in seen or not entry.isfile() or not entry.size:
                raise SystemExit(f"Invalid package member: {name}")
            seen.add(name)
            data = archive.extractfile(entry).read()
            if name == "usr/bin/tidelight":
                if entry.mode & 0o111 != 0o111 or data != expected:
                    raise SystemExit("DEB payload differs from the Linux application or cannot execute")
            elif name.endswith(".desktop"):
                config = configparser.ConfigParser(interpolation=None)
                config.read_string(data.decode())
                desktop = config["Desktop Entry"]
                if (desktop["Exec"], desktop["Icon"], desktop["Type"]) != ("tidelight", "tidelight", "Application"):
                    raise SystemExit("Invalid Tidelight launcher")
    proc.stdout.read()
if proc.returncode or seen != required:
    raise SystemExit(f"Invalid DEB or missing payload: {required - seen}")
print("Verified Debian executable, launcher and icon")
PYTHON
    ;;
  macos-arm64|macos-x64)
    app=src-tauri/target/release/bundle/macos/Tidelight.app/Contents
    arch=arm64
    if [[ "$platform" == macos-x64 ]]; then arch=x86_64; fi
    exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Info.plist")
    node .github/scripts/check-web-assets.cjs "bundle/macos/Tidelight.app/Contents/MacOS/$exe"
    lipo "$app/MacOS/$exe" -verify_arch "$arch"
    [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Info.plist") == "${VERSION:?}" ]]
    [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist") == app.tidelight.desktop ]]
    for field in NSAppleEventsUsageDescription NSAudioCaptureUsageDescription; do
      value=$(/usr/libexec/PlistBuddy -c "Print :$field" "$app/Info.plist")
      [[ -n "$value" ]]
    done
    links=$(otool -L "$app/MacOS/$exe")
    for framework in CoreAudio ScreenCaptureKit; do
      grep -Fq "/$framework.framework/" <<< "$links"
    done
    hdiutil verify "$installer"
    # Check the shipped app, not just the sibling bundle produced by Tauri.
    mount=$(mktemp -d)
    attached=false
    cleanup_image() {
      if [[ "$attached" == true ]]; then hdiutil detach "$mount" || return 1; fi
      rmdir "$mount"
    }
    trap cleanup_image EXIT
    hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount" "$installer"
    attached=true
    test -x "$mount/Tidelight.app/Contents/MacOS/$exe"
    diff -rq "$app" "$mount/Tidelight.app/Contents"
    ;;
  windows-x64)
    release=${TIDELIGHT_RELEASE_DIR:-src-tauri/target/release}
    node .github/scripts/check-web-assets.cjs tidelight.exe
    interpreter=python
    if ! command -v python >/dev/null; then interpreter=python3; fi
    "$interpreter" - "$installer" "$release/tidelight.exe" <<'PY'
import pathlib, struct, subprocess, sys

def payload(name):
    return subprocess.check_output(["7z", "x", "-so", sys.argv[1], name])

binary = pathlib.Path(sys.argv[2])
# Tauri patches the installer type for bundling, then restores the input.
marker = b"__TAURI_BUNDLE_TYPE_VAR_"
expected = binary.read_bytes().replace(marker + b"UNK", marker + b"NSS", 1)
if marker + b"NSS" not in expected or payload(binary.name) != expected:
    raise SystemExit("The NSIS payload differs from the Windows application")
# GNU builds load WebView2 dynamically. MSVC links its loader statically.
loader = binary.with_name("WebView2Loader.dll")
if loader.is_file() and payload(loader.name) != loader.read_bytes():
    raise SystemExit("Missing or mismatched WebView2 loader")
for path in sys.argv[1:]:
    with open(path, "rb") as f:
        if f.read(2) != b"MZ":
            raise SystemExit(f"Invalid executable: {path}")
        f.seek(60)
        f.seek(struct.unpack("<I", f.read(4))[0])
        if f.read(4) != b"PE\0\0":
            raise SystemExit(f"Invalid PE header: {path}")
        if path != sys.argv[1] and f.read(2) != b"\x64\x86":
            raise SystemExit("Expected x64 application")
PY
    ;;
  *) exit 1 ;;
esac
