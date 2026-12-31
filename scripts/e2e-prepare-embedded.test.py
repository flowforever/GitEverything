"""Fail-closed tests of the instrumented binary's source/lock proof."""
import importlib.util
import pathlib
import unittest
import os
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("overlay", pathlib.Path(__file__).with_name("e2e-prepare-embedded.py"))
overlay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(overlay)

def package(name, version, checksum="abc"):
    return {"name": name, "version": version, "source": "registry+test", "checksum": checksum}

class InstrumentationGuard(unittest.TestCase):
    def test_anchor_must_be_unique(self):
        self.assertEqual(overlay.one("a\n", "a", "b"), "b\n")
        for text in ("", "aa"):
            with self.assertRaises(RuntimeError):
                overlay.one(text, "a", "b")

    def test_mac_data_store_context_is_typed_and_fail_closed(self):
        base = "    let mut context = tauri::generate_context!();\n"
        changed = overlay.macos_data_store_context(base)
        self.assertIn("let mut bytes = [0u8; 16];", changed)
        self.assertIn("windows[0].data_store_identifier = Some(bytes);", changed)
        self.assertIn('assert!(windows[0].data_store_identifier.is_none());', changed)
        self.assertIn('GE_NATIVE_WEBVIEW_ID_APPLIED={}', changed)
        for bad in ("", base * 2):
            with self.assertRaises(RuntimeError):
                overlay.macos_data_store_context(bad)

    def test_windows_overlay_preserves_nonempty_profile_duplicate_and_restart_path(self):
        # A former historical overlay injected an unconditional empty-profile
        # and absent WebView2-UDF assertion before the single-instance plugin.
        # This current test overlay must preserve *every* source byte of that
        # startup path and add only the documented embedded WebDriver plugin.
        # This is a source-instrumentation guard, not native lifecycle evidence.
        context = "    let mut context = tauri::generate_context!();\n"
        singleton = "    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {\n        let _ = (app, argv);\n    }));\n"
        anchor = "    builder\n        .plugin(tauri_plugin_clipboard_manager::init())"
        lib = context + singleton + anchor + "\n"
        files = {
            "HEAD:src-tauri/Cargo.toml": "[dependencies]\n",
            "HEAD:src-tauri/src/lib.rs": lib,
            "HEAD:src-tauri/capabilities/default.json": '    "core:default",\n',
        }
        def exact_git(_source, *args):
            self.assertEqual(args[:1], ("show",))
            return files[args[1]].encode()
        with patch.dict(os.environ, {"RUNNER_OS": "Windows"}), patch.object(overlay, "git", side_effect=exact_git):
            actual = overlay.expected_contents(pathlib.Path("."))
        documented = anchor.replace("    builder\n", "    builder\n        .plugin(tauri_plugin_wdio_webdriver::init())\n")
        self.assertEqual(actual["src-tauri/src/lib.rs"], lib.replace(anchor, documented))
        self.assertTrue(actual["src-tauri/src/lib.rs"].startswith(context + singleton))
        self.assertNotIn("fixture profile read", actual["src-tauri/src/lib.rs"])
        self.assertNotIn("WEBVIEW2_USER_DATA_FOLDER", actual["src-tauri/src/lib.rs"])

    def test_pinned_plugin_added_without_replacing_existing_packages(self):
        old = {"package": [package("tauri", "2.12.2")]}
        new = {"package": old["package"] + [package("tauri-plugin-wdio-webdriver", overlay.VERSION)]}
        self.assertEqual(overlay.verify_lock(old, new)[0]["version"], overlay.VERSION)

    def test_existing_dependency_replacement_or_wrong_plugin_rejected(self):
        old = {"package": [package("tauri", "2.12.2")]}
        for packages in (
            [package("tauri", "2.13.0"), package("tauri-plugin-wdio-webdriver", overlay.VERSION)],
            [package("tauri", "2.12.2", "changed"), package("tauri-plugin-wdio-webdriver", overlay.VERSION)],
            old["package"] + [package("tauri-plugin-wdio-webdriver", "2.0.0")],
            old["package"] + [package("tauri-plugin-wdio-webdriver", overlay.VERSION, "")],
            old["package"],
        ):
            with self.assertRaises(RuntimeError):
                overlay.verify_lock(old, {"package": packages})

if __name__ == "__main__":
    unittest.main()
