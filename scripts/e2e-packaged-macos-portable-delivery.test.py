"""Local only: exact guard/negative cases. No macOS, GUI, or package execution."""
import ast
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
MODULE = HERE / "e2e-packaged-macos-portable-delivery.py"
spec = importlib.util.spec_from_file_location("delivery", MODULE)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
ROOT = HERE.parent


class DeliveryGuard(unittest.TestCase):
    def setUp(self):
        self.window = {"pid": 123, "window": 456, "binary": "/private/test/bin", "bundle": "/private/test/app",
                       "bundleId": m.BUNDLE_ID, "width": 1200, "height": 800, "foregroundVerified": True,
                       "ready": {"label": "Repositories", "role": "AXRadioButton",
                                 "existingGrant": True, "bounds": [20, 40, 120, 80]}}
        self.request = {k: self.window[k] for k in ("pid", "window", "binary", "bundle")}
        self.request.update(operation=m.QUIT_OPERATION, foregroundVerified=True, accessibilityExistingGrant=True,
                            eventExistingGrant=True, permissionsChanged=False, globalInputPosted=False, signalSent=False)
        self.retired = {k: self.window[k] for k in ("pid", "window", "binary", "bundle")}
        self.retired.update(pidAbsent=True, runningApplicationAbsent=True, exactBundleNotRunning=True,
                            windowAbsent=True, windowServerAvailable=True)

    def test_exact_normal_exit(self):
        m.validate_window(self.window, 123, Path("/private/test/app"), Path("/private/test/bin"))
        m.validate_exit(self.window, self.request, self.retired, 0, cleanup_signal_used=False)

    def test_reject_signal_cleanup_nonzero_wait_pid_reuse_wrong_or_missing_request(self):
        for status in (-15, -9, 1, 143, None, False):
            with self.subTest(status=status), self.assertRaises(ValueError):
                m.validate_exit(self.window, self.request, self.retired, status, cleanup_signal_used=False)
        with self.assertRaises(ValueError):
            m.validate_exit(self.window, self.request, self.retired, 0, cleanup_signal_used=True)
        for key, wrong in (("operation", "SIGTERM"), ("foregroundVerified", False),
                           ("eventExistingGrant", False), ("accessibilityExistingGrant", False),
                           ("permissionsChanged", True), ("globalInputPosted", True), ("signalSent", True),
                           ("pid", 124), ("window", 457), ("binary", "/unrelated"), ("bundle", "/unrelated")):
            with self.subTest(request=key), self.assertRaises(ValueError):
                m.validate_exit(self.window, {**self.request, key: wrong}, self.retired, 0, cleanup_signal_used=False)
        for key in ("pidAbsent", "runningApplicationAbsent", "exactBundleNotRunning", "windowAbsent",
                    "windowServerAvailable"):
            for value in (False, None):
                with self.subTest(retired=key, value=value), self.assertRaises(ValueError):
                    m.validate_exit(self.window, self.request, {**self.retired, key: value}, 0, cleanup_signal_used=False)
        for key, wrong in (("pid", 124), ("window", 457), ("bundle", "/other"), ("binary", "/other")):
            with self.subTest(retired=key), self.assertRaises(ValueError):
                m.validate_exit(self.window, self.request, {**self.retired, key: wrong}, 0, cleanup_signal_used=False)

    def test_reject_ambiguous_or_wrong_window(self):
        for key, wrong in (("pid", 124), ("window", 0), ("window", True), ("width", 10), ("height", 0),
                           ("bundleId", "other"), ("binary", "/other"), ("bundle", "/other"), ("foregroundVerified", False)):
            with self.subTest(key=key), self.assertRaises(ValueError):
                m.validate_window({**self.window, key: wrong}, 123, Path("/private/test/app"), Path("/private/test/bin"))

        for key, value in (("label", "Other"), ("role", "AXButton"), ("existingGrant", False), ("bounds", [0, 0, 0, 0])):
            with self.subTest(ready=key), self.assertRaises(ValueError):
                m.validate_window({**self.window, "ready": {**self.window["ready"], key: value}},
                                  123, Path("/private/test/app"), Path("/private/test/bin"))

    def test_exact_hosted_branch_and_private_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            temp = Path(tmp).resolve()
            source, out = temp / "ge-packaged-input", temp / "ge-packaged-macos-evidence"
            source.mkdir()
            out.mkdir()
            env = {"GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_OS": "macOS",
                   "GE_SIGNED_NATIVE_UI": m.SCENARIO, "GITHUB_REF": "refs/heads/test/e2e-signed-package-pilot",
                   "GITHUB_EVENT_NAME": "workflow_dispatch", "GITHUB_REPOSITORY": "flowforever/GitEverything",
                   "RUNNER_TEMP": str(temp), "GE_PACKAGED_DIR": str(source), "GE_E2E_OUTPUT_DIR": str(out)}
            self.assertEqual(m.environment(env), (temp, source, out))
            for key, value in (("GITHUB_ACTIONS", "false"), ("RUNNER_ENVIRONMENT", "self-hosted"),
                               ("RUNNER_OS", "Linux"), ("GE_SIGNED_NATIVE_UI", "global-app"),
                               ("GITHUB_REF", "refs/heads/master"), ("GITHUB_EVENT_NAME", "push"),
                               ("GITHUB_REPOSITORY", "other/repo"), ("GE_PACKAGED_DIR", str(out))):
                with self.subTest(key=key), self.assertRaises(ValueError):
                    m.environment({**env, key: value})
            out.rmdir()
            out.symlink_to(source, target_is_directory=True)
            with self.assertRaises(ValueError):
                m.environment(env)

    def test_mount_inventory_and_actual_readonly(self):
        self.assertEqual(m.mount_points({"images": [{"system-entities": [{"mount-point": "/test"}]}]}), {"/test"})
        with self.assertRaises(ValueError):
            m.mount_points({})
        with tempfile.TemporaryDirectory() as tmp:
            mount = Path(tmp)
            import plistlib
            from types import SimpleNamespace
            proc = SimpleNamespace(stdout=plistlib.dumps({"system-entities": [
                {"mount-point": str(mount), "dev-entry": "/dev/disk99"}]}))
            with patch.object(m, "subprocess_run", return_value=proc), patch.object(m, "actual_mounts", return_value={str(mount)}), patch.object(m.os, "statvfs", return_value=SimpleNamespace(f_flag=os.ST_RDONLY)):
                self.assertTrue(m.attach_mount(Path("/fixture.dmg"), mount)["actualMountReadOnly"])
            with patch.object(m, "subprocess_run", return_value=proc), patch.object(m, "actual_mounts", return_value={str(mount)}), patch.object(m.os, "statvfs", return_value=SimpleNamespace(f_flag=0)), self.assertRaises(ValueError):
                m.attach_mount(Path("/fixture.dmg"), mount)

    def test_exact_removal_of_owned_copy_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            bundle, profile, mount, public = [root / p for p in ("install", "profile", "mount", "public")]
            original = root / "source" / m.VERSION / m.ASSET
            original.parent.mkdir(parents=True)
            original.touch()
            with patch.object(m, "actual_mounts", return_value=set()), patch.object(m, "exact_payload", return_value=original):
                self.assertTrue(m.verify_removed(bundle, profile, mount, original, {}, [public])["originalSignedPayloadUnchanged"])
                for path in (bundle, profile, public):
                    path.mkdir()
                    with self.subTest(path=path), self.assertRaises(ValueError):
                        m.verify_removed(bundle, profile, mount, original, {}, [public])
                    path.rmdir()
            with patch.object(m, "actual_mounts", return_value={str(mount)}), self.assertRaises(ValueError):
                m.verify_removed(bundle, profile, mount, original, {}, [public])
            with patch.object(m, "actual_mounts", return_value=set()), patch.object(m, "exact_payload", side_effect=ValueError("changed asset")), self.assertRaises(ValueError):
                m.verify_removed(bundle, profile, mount, original, {}, [public])

    def test_exact_release_pin_and_fixture_guard(self):
        pins = json.loads((ROOT / "test/e2e/packaged/releases.json").read_bytes())["baseline"]
        self.assertEqual(pins["version"], m.VERSION)
        self.assertEqual(pins["commit"], m.BASELINE)
        self.assertEqual(next(a for a in pins["assets"] if a["name"] == m.ASSET),
                         {"name": m.ASSET, "bytes": m.ASSET_BYTES, "digest": "sha256:" + m.ASSET_SHA})
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            actual = root / m.VERSION / m.ASSET
            actual.parent.mkdir()
            actual.touch()
            proof = {"platform": "macos", "version": m.VERSION, "releaseCommit": m.BASELINE,
                     "assetPath": str(actual), "asset": next(a for a in pins["assets"] if a["name"] == m.ASSET)}
            for key, value in (("platform", "windows"), ("version", "0.15.110"),
                               ("releaseCommit", "0"*40), ("assetPath", "/other")):
                with self.subTest(key=key), self.assertRaises(ValueError):
                    m.exact_payload(root, {**proof, key: value})
            with self.assertRaises(ValueError):
                m.exact_payload(root, proof)  # byte count not exact
            owned = root / "owned"
            owned.mkdir()
            m.ensure_owned_directory(owned)
            alias = root / "alias"
            alias.symlink_to(owned, target_is_directory=True)
            with self.assertRaises(ValueError):
                m.ensure_owned_directory(alias)

    def test_credential_free_app_environment(self):
        root = Path("/owned")
        env = m.app_environment({"GITHUB_TOKEN": "not-real", "GH_TOKEN": "not-real",
                                 "SSH_AUTH_SOCK": "not-real", "http_proxy": "outside"}, root, root / "profile")
        for key in ("GITHUB_TOKEN", "GH_TOKEN", "SSH_AUTH_SOCK"):
            self.assertNotIn(key, env)
        self.assertEqual(env["GD_SETTINGS_DIR"], "/owned/profile")
        self.assertEqual(env["GIT_ALLOW_PROTOCOL"], "file")
        self.assertEqual(env["http_proxy"], "http://127.0.0.1:1")

    def test_static_command_and_exact_workflow_scope(self):
        workflow = (ROOT / ".github/workflows/e2e-regression.yml").read_text()
        linux = workflow.split("  signed-package-consumer-linux:")[1].split("  signed-package-consumer-windows:")[0]
        win = workflow.split("  signed-package-consumer-windows:")[1].split("  signed-package-consumer-macos:")[0]
        mac = workflow.split("  signed-package-consumer-macos:")[1]
        self.assertIn("if: ${{ false }}", linux)
        self.assertIn("if: ${{ false }}", win)
        self.assertNotIn("if: ${{ false }}", mac)
        self.assertIn("{platform: macos, runner: macos-26-intel, scenario: portable-delivery}", mac)
        self.assertEqual(mac.count("- {platform:"), 1)
        self.assertIn("e2e-packaged-pilot-artifacts.py download-prior", mac)
        self.assertIn("GE_SIGNED_NATIVE_UI: macos-portable-delivery", mac)
        self.assertNotIn("docker build", mac)
        self.assertNotIn("upgrade-rollback", mac)
        self.assertNotIn("global-app-external", mac)
        self.assertNotIn("pnpm", mac)
        text = MODULE.read_text()
        tree = ast.parse(text)
        main = next(v for v in tree.body if isinstance(v, ast.FunctionDef) and v.name == "run")
        cleanup = next(v for v in main.body if isinstance(v, ast.Try)).finalbody
        terminate_calls = [n for n in ast.walk(main) if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "terminate"]
        self.assertEqual(len(terminate_calls), 1)
        self.assertIn(terminate_calls[0], [n for s in cleanup for n in ast.walk(s)])
        self.assertIn("normal_wait_status = app.wait(timeout=30)", text)
        self.assertLess(text.index("validate_exit(window, request, retired, normal_wait_status"), text.index('emit(out, "delivery-process-exit.json"'))
        self.assertLess(text.index("result = verify_removed("), text.index('emit(out, "external-ui-report.json"'))
        swift = (ROOT / "test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        # Python tempfile.mkdtemp chooses exactly eight characters from
        # [a-z0-9_]; a random underscore must remain a valid owned root.
        self.assertIn("[a-z0-9_]{8}$", swift)
        self.assertEqual(swift.count("postToPid(pid)"), 2)
        self.assertIn("virtualKey: 12", swift)
        self.assertIn("kill(pid, 0) == -1 && errno == ESRCH", swift)
        for forbidden in ("CGRequestPostEventAccess", "AXIsProcessTrustedWithOptions", "forceTerminate", "SIGTERM", "SIGKILL", ".post(tap:"):
            self.assertNotIn(forbidden, swift)


if __name__ == "__main__":
    unittest.main()
