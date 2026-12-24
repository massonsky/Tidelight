"""Package a Windows x64 screensaver without starting it."""
import argparse
import os
from pathlib import Path
import struct
from zipfile import ZipFile, ZIP_DEFLATED


def check_x64(path):
    with path.open("rb") as binary:
        if binary.read(2) != b"MZ":
            raise SystemExit(f"Expected Windows executable in {path}")
        binary.seek(60)
        binary.seek(struct.unpack("<I", binary.read(4))[0])
        if binary.read(6) != b"PE\0\0\x64\x86":
            raise SystemExit(f"Expected an x64 PE image in {path}")


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--mingw", action="store_true", help="Include the dynamic WebView2 loader")
args = parser.parse_args()
release = Path(os.environ.get("TIDELIGHT_RELEASE_DIR", "src-tauri/target/release"))
files = {"Tidelight.scr": release / "tidelight.exe"}
if args.mingw:
    files["WebView2Loader.dll"] = release / "WebView2Loader.dll"
for source in files.values():
    check_x64(source)

archive = Path("dist") / f"Tidelight-{os.environ['VERSION']}-windows-x64-saver.zip"
archive.parent.mkdir(exist_ok=True)
with ZipFile(archive, "w", ZIP_DEFLATED) as output:
    for name, source in files.items():
        output.write(source, name)
with ZipFile(archive) as bundle:
    if bundle.namelist() != list(files):
        raise SystemExit("Unexpected screensaver archive contents")
    for name, source in files.items():
        if bundle.read(name) != source.read_bytes():
            raise SystemExit(f"Archived {name} differs from build output")
print(archive)
