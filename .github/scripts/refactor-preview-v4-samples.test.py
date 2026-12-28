import importlib.util
from pathlib import Path
import shutil
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("samples", Path(__file__).with_name("refactor-preview-v4-samples.py"))
samples = importlib.util.module_from_spec(spec)
spec.loader.exec_module(samples)


class Samples(unittest.TestCase):
    def test_actual_exact_four_manifests_and_docs(self):
        with tempfile.TemporaryDirectory() as tmp:
            result = samples.pack_samples(samples.SOURCE / "examples/plugins", Path(tmp) / "examples.zip")
            self.assertEqual([row["name"] for row in result["files"]], sorted(samples.FILES))
            self.assertTrue(result["declarativeOnly"])
            self.assertFalse(result["worker"])

    def test_reject_mutated_extra_or_link(self):
        for kind in ("modified", "extra", "link"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp).resolve() / "plugins"
                shutil.copytree(samples.SOURCE / "examples/plugins", root)
                manifest = root / "structured-dashboard/manifest.json"
                if kind == "modified":
                    manifest.write_text("{}")
                elif kind == "extra":
                    (manifest.parent / "exec.sh").write_text("exit 0")
                else:
                    manifest.unlink()
                    manifest.symlink_to(samples.SOURCE / "examples/plugins/structured-dashboard/manifest.json")
                with self.assertRaises(AssertionError):
                    samples.read_samples(root)


if __name__ == "__main__":
    unittest.main()
