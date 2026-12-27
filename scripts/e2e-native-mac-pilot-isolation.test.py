"""Local filesystem tests only; this never launches Mac or sends input."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
import json
import re

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("isolation", HERE / "e2e-native-mac-pilot-isolation.py")
iso = importlib.util.module_from_spec(spec)
spec.loader.exec_module(iso)


class Isolation(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.temp = Path(self.tmp.name).resolve()
        self.root = self.temp / "ge-native-mac.abcdef"
        self.root.mkdir(mode=0o700)
        self.out = self.temp / "ge-native-mac-single-build-pilot"
        self.out.mkdir()
        iso.initialize(self.root, self.temp, self.out)
        (self.root / "test-config.json").write_text(json.dumps({"app": {"appDirectoriesOverride": str(self.root / "profile")}}))
        (self.root / "gitdesktop").write_bytes(b"test candidate fixture binary sentinel")
        self.core = self.out / "core"
        self.core.mkdir()
        self.branch = self.out / "desktop-branch-history"

    def test_two_independent_profiles_same_absolute_destination_and_unique_runtime_ids(self):
        iso.prepare(self.root, self.temp, self.out, "core", self.core)
        (self.root / "profile" / "settings.json").write_text("core sentinel")
        (self.root / "home" / "FixtureCheckout" / "fixture.txt").write_text("core bytes")
        iso.archive(self.root, self.temp, self.out, "core", self.core)
        self.branch.mkdir()
        iso.prepare(self.root, self.temp, self.out, "desktop-branch-history", self.branch)
        self.assertEqual(list((self.root / "profile").iterdir()), [])
        self.assertEqual(list((self.root / "home" / "FixtureCheckout").iterdir()), [])
        self.assertEqual((self.root / "archive/core/profile/settings.json").read_text(), "core sentinel")
        self.assertEqual((self.root / "archive/core/home/FixtureCheckout/fixture.txt").read_text(), "core bytes")
        self.assertNotEqual((self.core / "test-webview-id.txt").read_text(), (self.branch / "test-webview-id.txt").read_text())

    def test_refuses_wrong_scenario_nonempty_and_symlink(self):
        with self.assertRaises(RuntimeError):
            iso.prepare(self.root, self.temp, self.out, "unknown", self.core)
        (self.root / "profile" / "settings.json").write_text("existing")
        with self.assertRaises(RuntimeError):
            iso.prepare(self.root, self.temp, self.out, "core", self.core)
        self.assertEqual((self.root / "profile/settings.json").read_text(), "existing")
        (self.root / "profile/settings.json").unlink()
        (self.root / "profile").rmdir()
        sentinel = self.temp / "foreign"
        sentinel.mkdir()
        (sentinel / "keep").write_text("foreign unchanged")
        (self.root / "profile").symlink_to(sentinel)
        with self.assertRaises(RuntimeError):
            iso.prepare(self.root, self.temp, self.out, "core", self.core)
        self.assertEqual((sentinel / "keep").read_text(), "foreign unchanged")

    def test_refuses_wrong_config_and_out_of_order(self):
        self.branch.mkdir()
        with self.assertRaises(FileNotFoundError):
            iso.prepare(self.root, self.temp, self.out, "desktop-branch-history", self.branch)
        (self.root / "test-config.json").write_text(json.dumps({"app": {"appDirectoriesOverride": str(self.temp / "other")}}))
        with self.assertRaises(RuntimeError):
            iso.prepare(self.root, self.temp, self.out, "core", self.core)

    def test_pilot_uses_one_build_and_same_unmodified_native_phase_calls(self):
        pilot = (HERE / "e2e-native-macos-single-build-pilot.sh").read_text()
        canonical = (HERE / "e2e-native-macos.sh").read_text()
        self.assertEqual(pilot.count("pnpm tauri build --no-bundle"), 1)
        self.assertIn("for pilot_scenario in core desktop-branch-history", pilot)
        self.assertLess(pilot.index("pnpm tauri build"), pilot.index("for pilot_scenario in"))
        for line in ("node scripts/e2e-native-macos.mjs fresh", "node scripts/e2e-native-macos.mjs seeded"):
            self.assertEqual(pilot.count(line), canonical.count(line))
        self.assertIn('cmp "$pilot_output/test-binary-sha256.txt"', pilot)
        self.assertIn('test "$listener" = \'n127.0.0.1:4444\'', pilot)
        self.assertIn('test "$(ps -p "$app_pid" -o comm=)" = "$GE_NATIVE_BIN"', pilot)


    def test_optional_pilots_exact_scope_and_canonical_unmodified(self):
        repo=HERE.parent
        condition="github.event_name == 'pull_request' && github.event.pull_request.number == 351 && github.head_ref == 'test/e2e-parallel-full-product-coverage' && github.repository == 'flowforever/GitEverything' && github.event.pull_request.head.repo.full_name == github.repository"
        for f,runner,artifact in (
            ("e2e-native-macos-single-build-pilot.yml","macos-26-intel","nonadmission-mac-single-build-pilot-"),
            ("e2e-macos-arm-smoke.yml","macos-15","e2e-packaged-macos-arm64-smoke-"),
        ):
            w=(repo/".github/workflows"/f).read_text()
            self.assertIn("if: ${{ "+condition+" }}",w)
            self.assertIn("runs-on: "+runner,w)
            self.assertIn("name: "+artifact,w)
            self.assertNotIn("continue-on-error",w)
            self.assertNotIn("workflow_dispatch:",w)
            self.assertNotIn("schedule:",w)
            self.assertIn("contents: read",w)
            self.assertNotIn("packages: write",w)
            self.assertNotIn("contents: write",w)
            self.assertNotIn("persist-credentials: true",w)
        canonical=(repo/".github/workflows/e2e-regression.yml").read_text()
        self.assertNotIn("macos-single-build-pilot",canonical)
        self.assertNotIn("macos-arm64-smoke",canonical)


if __name__ == "__main__":
    unittest.main()
