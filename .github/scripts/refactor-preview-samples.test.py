import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
import zipfile

spec=importlib.util.spec_from_file_location("samples", Path(__file__).with_name("refactor-preview-samples.py"))
samples=importlib.util.module_from_spec(spec);spec.loader.exec_module(samples)

class SamplesTest(unittest.TestCase):
    def seed(self, root):
        source=root/"examples";source.mkdir()
        (source/"README.md").write_text("Declarative example")
        for folder, identity in samples.EXAMPLES.items():
            d=source/folder;d.mkdir()
            manifest={"schemaVersion":1,"id":identity,"displayName":"Example","publisher":"example","version":"1.0.0","engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},"runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],"contributes":{"views":[],"reviewProfiles":[]}}
            (d/"manifest.json").write_text(json.dumps(manifest))
        return source
    def test_safe_fixed_archive(self):
        with tempfile.TemporaryDirectory() as path:
            root=Path(path);source=self.seed(root);output=root/"samples.zip"
            meta=samples.pack(source,output)
            self.assertEqual(len(meta["sha256"]),64)
            with zipfile.ZipFile(output) as archive:self.assertEqual(sorted(archive.namelist()),["README.md","repo-dashboard/manifest.json","review-skill-pack/manifest.json"])
    def test_executable_permission_or_symlink_rejected(self):
        for kind in ("script","runtime","permissions","symlink"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as path:
                root=Path(path);source=self.seed(root);manifest=source/"repo-dashboard"/"manifest.json"
                if kind=="script": (manifest.parent/"run.py").write_text("pass")
                elif kind=="symlink": manifest.rename(root/"elsewhere");manifest.symlink_to(root/"elsewhere")
                else:
                    data=json.loads(manifest.read_text());data[kind]={"kind":"javascript"} if kind=="runtime" else ["fs.write"];manifest.write_text(json.dumps(data))
                with self.assertRaises(AssertionError):samples.pack(source,root/"samples.zip")

if __name__=="__main__":unittest.main()
