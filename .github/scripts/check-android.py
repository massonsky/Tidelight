"""Validate the merged release manifest and all native APK payloads without installation."""
import os
import re
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ANDROID = "{http://schemas.android.com/apk/res/android}"
PACKAGE = "app.tidelight.mobile"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_manifest(root, version, code):
    require(root.get("package") == PACKAGE, "Android package identity changed")
    require(root.get(ANDROID + "versionName") == version, "version name mismatch")
    require(root.get(ANDROID + "versionCode") == code and int(code) > 0, "version code mismatch")
    sdk = root.find("uses-sdk")
    require(sdk.get(ANDROID + "minSdkVersion") == "29", "expected Android 10 minimum")
    require(sdk.get(ANDROID + "targetSdkVersion") == "36", "expected target SDK 36")
    permissions = {p.get(ANDROID + "name") for p in root.findall("uses-permission")}
    for permission in ("RECORD_AUDIO", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MEDIA_PROJECTION"):
        require("android.permission." + permission in permissions, f"missing {permission}")
    app = root.find("application")
    require(app.get(ANDROID + "debuggable", "false") == "false", "debuggable release")
    require(app.get(ANDROID + "usesCleartextTraffic") == "false", "cleartext traffic enabled")
    services = {s.get(ANDROID + "name"): s for s in app.findall("service")}
    for name, exported, permission, action in [
        ("TidelightDream", "true", "BIND_DREAM_SERVICE", "dreams.DreamService"),
        ("LiveWallpaper", "true", "BIND_WALLPAPER", "wallpaper.WallpaperService"),
        ("SessionAccess", "false", "BIND_NOTIFICATION_LISTENER_SERVICE",
         "notification.NotificationListenerService"),
        ("PlaybackService", "false", None, None),
    ]:
        service = services.get(f"{PACKAGE}.{name}")
        require(service is not None, f"missing {name}")
        require(service.get(ANDROID + "exported") == exported, f"wrong exported flag for {name}")
        if permission:
            require(service.get(ANDROID + "permission") == "android.permission." + permission,
                    f"wrong permission for {name}")
            actions = {a.get(ANDROID + "name") for a in service.findall("intent-filter/action")}
            require("android.service." + action in actions, f"missing intent for {name}")
        else:
            kind = service.get(ANDROID + "foregroundServiceType", "")
            require(kind in ("0x20", "mediaProjection"), "missing mediaProjection type")
            require(service.get(ANDROID + "stopWithTask") == "true", "capture survives task removal")


def check_library(data, name):
    # ELF64 little-endian shared object, AArch64. ZIP alignment is checked separately.
    require(data[:6] == b"\x7fELF\x02\x01" and struct.unpack_from("<HH", data, 16) == (3, 183),
            f"{name} is not an ARM64 shared object")
    offset, = struct.unpack_from("<Q", data, 32)
    size, count = struct.unpack_from("<HH", data, 54)
    require(size == 56 and offset + size * count <= len(data), f"invalid program headers in {name}")
    executable = False
    for index in range(count):
        kind, flags, start, address, _, length, memory, alignment = struct.unpack_from(
            "<IIQQQQQQ", data, offset + index * size)
        if kind != 1:  # PT_LOAD
            continue
        require(alignment >= 16384 and alignment & (alignment - 1) == 0
                and start % alignment == address % alignment, f"{name} segment {index} lacks 16 KB alignment")
        require(length <= memory and start + length <= len(data), f"truncated segment in {name}")
        executable |= bool(flags & 1 and length)
    require(executable, f"{name} has no executable segment")


def check_plugin(smali):
    # R8 can leave names in the DEX string pool while removing the methods
    # or runtime annotations that Tauri discovers through reflection.
    prefix = ".annotation runtime Lapp/tauri/annotation/"
    require(prefix + "TauriPlugin;" in smali, "missing plugin annotation")
    commands = ("importPreset", "importLyrics", "exportPreset", "mediaAccess", "mediaSessions", "mediaControl",
                "startCapture", "stopCapture", "captureStatus", "wallpaperScene", "dreamSettings")
    required = dict.fromkeys(commands, "Command")
    required.update(onPreset="ActivityCallback", onLyrics="ActivityCallback", onProjection="ActivityCallback",
                    requestProjection="PermissionCallback")
    for name, annotation in required.items():
        # ActivityResult can be renamed by R8, unlike Tauri's Invoke.
        result = r"L[^;\s]+;" if annotation == "ActivityCallback" else ""
        signature = rf"^\.method public (?:final )?{name}\(Lapp/tauri/plugin/Invoke;{result}\)V$"
        match = re.search(signature, smali, re.MULTILINE)
        require(match, f"missing public plugin method {name}")
        body = smali[match.end():].split(".end method", 1)[0]
        require(prefix + annotation + ";" in body, f"missing {annotation} on {name}")
    require("android.intent.action.OPEN_DOCUMENT" in smali, "missing document picker")


def check_signer(apk):
    signer = Path(os.environ["ANDROID_HOME"]) / "build-tools/36.0.0/apksigner"
    report = subprocess.check_output([signer, "verify", "--print-certs", apk], text=True,
                                     env={**os.environ, "JAVA_OPTS": "-Djava.awt.headless=true"})
    certs = re.findall(r"^Signer #\d+ certificate SHA-256 digest: ([a-fA-F0-9]{64})$", report, re.M)
    require(len(certs) == 1, "expected one verified APK signer")
    expected = os.getenv("ANDROID_SIGNER_SHA256", "")
    if expected:
        expected = expected.strip().lower()
        require(re.fullmatch(r"[a-f0-9]{64}|(?:[a-f0-9]{2}:){31}[a-f0-9]{2}", expected),
                "invalid ANDROID_SIGNER_SHA256")
        require(certs[0].lower() == expected.replace(":", ""), "Android signer certificate mismatch")
    print("Verified APK signer SHA-256", certs[0])


def main(apk):
    check_signer(apk)
    analyzer = Path(os.environ["ANDROID_HOME"]) / "cmdline-tools/latest/bin/apkanalyzer"

    def inspect(*args):
        return subprocess.check_output([analyzer, *args, apk], text=True,
                                       env={**os.environ, "JAVA_OPTS": "-Djava.awt.headless=true"})

    xml = inspect("manifest", "print")
    check_plugin(inspect("dex", "code", "--class", PACKAGE + ".PlaybackPlugin"))
    properties = Path("apps/android/src-tauri/gen/android/app/tauri.properties")
    values = dict(line.split("=", 1) for line in properties.read_text().splitlines() if "=" in line)
    check_manifest(ET.fromstring(xml), os.environ["VERSION"], values["tauri.android.versionCode"])
    with zipfile.ZipFile(apk) as archive:
        libraries = [n for n in archive.namelist() if n.startswith("lib/") and n.endswith(".so")]
        require("lib/arm64-v8a/libtidelight_mobile.so" in libraries, "missing Rust library")
        require(len(set(libraries)) == len(libraries), "duplicate native library")
        for name in libraries:
            require(name.startswith("lib/arm64-v8a/"), f"unexpected ABI in {name}")
            check_library(archive.read(name), name)
    print("Verified Android release manifest, services, Tauri callbacks and ARM64 ELF load segments")


if __name__ == "__main__":
    main(sys.argv[1])
