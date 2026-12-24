"""Record native build outputs, verify downloads and publish an explicit file list."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def digest(path):
    if path.is_symlink() or not path.is_file() or not path.stat().st_size:
        raise ValueError(f"Missing or invalid package: {path}")
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def packages(root, version, platform):
    prefix = f"Tidelight-{version}-{platform}"
    if platform == "android-arm64":
        apks = list(root.glob("*.apk"))
        if len(apks) != 1 or apks[0].name not in (prefix + ".apk", prefix + "-preview.apk"):
            raise ValueError("Expected one versioned ARM64 APK")
        return apks
    suffixes = {
        "linux-x64": [".deb"],
        "windows-x64": [".exe", "-saver.zip"],
        "macos-x64": [".dmg", "-saver.zip", ".app.tar.gz"],
        "macos-arm64": [".dmg", "-saver.zip", ".app.tar.gz"],
    }
    return [root / (prefix + ext) for ext in suffixes[platform]]


PLATFORMS = ("linux-x64", "windows-x64", "macos-x64", "macos-arm64", "android-arm64")


def validate_version(version):
    if not re.fullmatch(r"(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}(?:-[\w-]+(?:\.[\w-]+)*)?", version, re.ASCII):
        raise ValueError("Expected a numeric version with optional prerelease suffix")


def source_version(root, tag=None):
    import tomllib

    desktop = root / "src-tauri"
    mobile = root / "apps/android/src-tauri"

    def cargo(directory):
        with (directory / "Cargo.toml").open("rb") as manifest:
            return tomllib.load(manifest)["package"]["version"]

    version = cargo(desktop)
    validate_version(version)
    for directory in (desktop, mobile):
        config = directory / "tauri.conf.json"
        override = json.loads(config.read_bytes()).get("version", version)
        if override != version or cargo(directory) != version:
            raise ValueError(f"Expected {version} in {directory} Cargo and Tauri manifests")
    if tag is not None and tag != f"v{version}":
        raise ValueError(f"Expected tag v{version}")
    return version


def check(root, version, commit, record=None):
    validate_version(version)
    verified = {}
    for platform in ([record] if record else PLATFORMS):
        files = {p.name: digest(p) for p in packages(root, version, platform)}
        expected = {"commit": commit, "files": files}
        manifest = root / f"{platform}.json"
        if record:
            manifest.write_text(json.dumps(expected), encoding="utf-8")
        elif manifest.is_symlink() or json.loads(manifest.read_text(encoding="utf-8")) != expected:
            raise ValueError(f"Build commit or package digest mismatch for {platform}")
        verified.update(files)
    return verified


def release(root, version, commit, tag, signed):
    if tag != f"v{version}":
        raise ValueError("Tag does not match package version")
    files = check(root, version, commit)
    prerelease = "-" in version
    if not prerelease and not version.startswith("0."):
        if not signed or any(name.endswith("-preview.apk") for name in files):
            raise ValueError("Stable releases require signed updates and a persistent Android key")
    if signed:
        feed = root / "latest.json"
        files[feed.name] = digest(feed)
        if prerelease or json.loads(feed.read_bytes())["version"] != version:
            raise ValueError("Unexpected update channel or version")
    else:
        files = {n: d for n, d in files.items() if not n.endswith(".app.tar.gz")}
    with (root / "SHA256SUMS.txt").open("w", encoding="ascii", newline="\n") as out:
        for name, sha in files.items():
            print(sha, name, sep="  ", file=out)
    return ["gh", "release", "create", tag, "--verify-tag", "--generate-notes",
            "--title", f"Tidelight {tag}", *(["--prerelease"] if prerelease else []),
            *files, "SHA256SUMS.txt"]


if __name__ == "__main__":
    if sys.argv[1:] == ["version"]:
        tag = os.environ["GITHUB_REF_NAME"] if os.getenv("GITHUB_REF_TYPE") == "tag" else None
        print(source_version(Path.cwd(), tag))
        sys.exit(0)

    root = Path("dist")
    version, commit = os.environ["VERSION"], os.environ["GITHUB_SHA"]
    if sys.argv[1:] == ["publish"]:
        command = release(root, version, commit, os.environ["GITHUB_REF_NAME"],
                          os.environ["SIGNED_UPDATES"] == "true")
        subprocess.run([*command, "--repo", os.environ["GITHUB_REPOSITORY"]], cwd=root, check=True)
    elif sys.argv[1:] == ["verify"]:
        check(root, version, commit)
    elif len(sys.argv) == 3 and sys.argv[1] == "record" and sys.argv[2] in PLATFORMS:
        check(root, version, commit, sys.argv[2])
    else:
        sys.exit("Expected version, record PLATFORM, verify or publish")
