import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("physical_fixture", Path(__file__).with_name("fixture.py"))
fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture)


class PhysicalFixtureTest(unittest.TestCase):
    def setUp(self):
        self.parent = tempfile.TemporaryDirectory()
        self.addCleanup(self.parent.cleanup)
        with patch.object(tempfile, "tempdir", self.parent.name):
            self.root = fixture.create()

    def test_exact_checkout_roster_real_changes_and_guarded_edits(self):
        before = fixture.snapshot(self.root)
        self.assertEqual(set(before["repos"]), set(fixture.REPOS))
        a, b = before["repos"]["alpha-main"], before["repos"]["beta-main"]
        self.assertEqual(Path(a["path"]).name, Path(b["path"]).name)
        self.assertNotEqual(a["head"], b["head"])
        self.assertEqual(before["repos"]["active"]["head"], a["head"])
        self.assertEqual(before["repos"]["recent"]["head"], b["head"])
        self.assertEqual(a["status"], "\n".join(" M " + p for p in fixture.TRACKPAD))
        self.assertEqual(b["status"], "")
        self.assertEqual(before["repos"]["active"]["status"], "")
        fixture.tray_edit(self.root, "active")
        after = fixture.snapshot(self.root)
        self.assertEqual(after["repos"]["active"]["status"], " M tray-edit.txt")
        self.assertNotEqual(after["repos"]["active"]["filesSha256"]["tray-edit.txt"],
                            before["repos"]["active"]["filesSha256"]["tray-edit.txt"])
        for role in ("alpha-main", "beta-main", "recent"):
            self.assertEqual(before["repos"][role], after["repos"][role])
        self.assertEqual(before["repos"]["active"]["indexEntries"], after["repos"]["active"]["indexEntries"])
        with self.assertRaisesRegex(RuntimeError, "must start clean"):
            fixture.tray_edit(self.root, "active")

    def test_reject_non_fixture_and_non_pinned_asset(self):
        other = Path(self.parent.name).resolve() / "ordinary"
        other.mkdir()
        with self.assertRaisesRegex(RuntimeError, "Refusing"):
            fixture.snapshot(other)
        bad = other / "GitDesktop-Flowforever-macos-universal.dmg"
        bad.write_bytes(b"not a genuine release")
        with self.assertRaisesRegex(RuntimeError, "digest/size"):
            fixture.verify_asset(bad)

    def test_reject_linked_git_escape_before_git_command(self):
        repo = self.root / fixture.REPOS["active"][0]
        (repo / ".git").write_text("gitdir: " + self.parent.name + "\n", "utf-8")
        with self.assertRaisesRegex(RuntimeError, "escapes fixture"):
            fixture.snapshot(self.root)

    def test_payloads_use_only_fixed_synthetic_roles_and_template_not_run(self):
        for role in ("active", "recent"):
            for suffix, kind in (("pre", "PreToolUse"), ("post", "PostToolUse"), ("end", "SessionEnd")):
                data = json.loads((self.root / "hook-input" / f"{role}-{suffix}.json").read_text("utf-8"))
                self.assertEqual(data["cwd"], str(self.root / fixture.REPOS[role][0]))
                self.assertEqual(data["hook_event_name"], kind)
                self.assertEqual(data["session_id"], "physical-fixture-" + role)
        report = json.loads((self.root / "evidence" / "evidence-template.json").read_text("utf-8"))
        catalog = json.loads((Path(__file__).parents[1] / "catalog" / "cases.json").read_text("utf-8"))
        expected = {(c["id"], m["platform"]) for c in catalog["cases"]
                    for m in c["required_matrix"] if m["level"] == "physical"}
        self.assertEqual(len(expected), 8)
        self.assertEqual({(c["caseId"], c["platform"]) for c in report["cells"]}, expected)
        self.assertTrue(all(c["result"] == "not-run" and c["operator"] is None
                            and c["device"]["physical"] is None and not c["artifactIndex"]
                            and all(s["result"] == "not-run" and not s["evidence"] for s in c["steps"])
                            for c in report["cells"]))


if __name__ == "__main__":
    unittest.main()
