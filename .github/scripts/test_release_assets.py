import json
from pathlib import Path
import tempfile
import unittest

from release_assets import PLATFORMS, check, packages, release, source_version


class SourceVersionTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.desktop = self.root / "src-tauri"
        self.mobile = self.root / "apps/android/src-tauri"
        for directory in (self.desktop, self.mobile):
            directory.mkdir(parents=True)
            (directory / "Cargo.toml").write_text('[package]\nversion = "1.0.0-rc.1"\n')
            (directory / "tauri.conf.json").write_text(
                '{}' if directory == self.desktop else '{"version":"1.0.0-rc.1"}')

    def test_inherited_desktop_version(self):
        self.assertEqual(source_version(self.root, "v1.0.0-rc.1"), "1.0.0-rc.1")
        with self.assertRaisesRegex(ValueError, "Expected tag"):
            source_version(self.root, "v1.0.0")

    def test_stale_version(self):
        for manifest in (self.mobile / "Cargo.toml", self.mobile / "tauri.conf.json",
                         self.desktop / "tauri.conf.json"):
            with self.subTest(manifest=manifest):
                original = manifest.read_text()
                manifest.write_text('[package]\nversion = "0.1.0"\n' if manifest.suffix == ".toml"
                                    else '{"version":"0.1.0"}')
                with self.assertRaisesRegex(ValueError, "Cargo and Tauri"):
                    source_version(self.root)
                manifest.write_text(original)


class ReleaseTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def stage(self, version="1.0.0", preview=False):
        self.version = version
        suffix = "-preview" if preview else ""
        (self.root / f"Tidelight-{version}-android-arm64{suffix}.apk").write_bytes(b"apk")
        for platform in PLATFORMS:
            for path in packages(self.root, version, platform):
                path.write_bytes(path.name.encode())
            check(self.root, version, "revision", platform)
        (self.root / "latest.json").write_text(json.dumps({"version": version}))

    def plan(self, signed=True):
        return release(self.root, self.version, "revision", "v" + self.version, signed)

    def test_signed(self):
        self.stage()
        command = self.plan()
        self.assertIn("latest.json", command)
        self.assertNotIn("--prerelease", command)
        self.assertNotIn("linux-x64.json", command)
        sums = (self.root / "SHA256SUMS.txt").read_text().splitlines()
        self.assertEqual(len(sums), 11)
        self.assertEqual([line.split()[1] for line in sums], command[-12:-1])

    def test_preview(self):
        self.stage("1.0.0-rc.1", True)
        command = self.plan(False)
        self.assertIn("--prerelease", command)
        self.assertNotIn("latest.json", command)
        self.assertFalse(any(name.endswith(".app.tar.gz") for name in command))

    def test_zero_major(self):
        self.stage("0.1.0", True)
        self.assertIn("Tidelight-0.1.0-android-arm64-preview.apk", self.plan(False))

    def test_preview_blocked(self):
        self.stage(preview=True)
        with self.assertRaises(ValueError):
            self.plan()

    def test_stable_requires_feed(self):
        self.stage()
        with self.assertRaises(ValueError):
            self.plan(False)
        (self.root / "latest.json").write_text('{"version":"0.1.0"}')
        with self.assertRaises(ValueError):
            self.plan()

    def test_ambiguous_or_unknown_apk(self):
        self.stage()
        (self.root / "Tidelight-1.0.0-android-arm64-custom.apk").write_bytes(b"other")
        with self.assertRaises(ValueError):
            self.plan()
        (self.root / "Tidelight-1.0.0-android-arm64.apk").unlink()
        with self.assertRaises(ValueError):
            self.plan()

    def test_wrong_commit_or_tag(self):
        self.stage()
        with self.assertRaises(ValueError):
            check(self.root, self.version, "different")
        with self.assertRaises(ValueError):
            release(self.root, self.version, "revision", "v1.0.1", True)

    def test_modified_package(self):
        self.stage()
        path = next(self.root.glob("*.exe"))
        for data in (b"tampered", b""):
            path.write_bytes(data)
            with self.assertRaises(ValueError):
                self.plan()

    def test_metadata_cannot_bypass_stable_policy(self):
        with self.assertRaises(ValueError):
            check(self.root, "1.0.0+build-id", "revision")


if __name__ == "__main__":
    unittest.main()
