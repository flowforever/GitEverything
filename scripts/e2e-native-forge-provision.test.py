"""Synthetic guards + optional actual independently downloaded archive proof.
Never installs, invokes sudo, or executes extracted tools.
"""
import importlib.util
import os
import pathlib
import tempfile
import unittest
from unittest.mock import patch
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("provision",HERE/"e2e-native-forge-provision.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ProvisionTests(unittest.TestCase):
    def test_reviewed_exact_pins(self):
        pins=m.read_pins()
        self.assertEqual(pins["gh"]["version"],"2.94.0")
        self.assertEqual(pins["glab"]["version"],"1.105.0")
        self.assertEqual(pins["gh"]["path"],"/opt/ge-e2e-forge-bin/gh")
    def test_modified_or_missing_archive_cannot_extract(self):
        pins=m.read_pins()
        with tempfile.TemporaryDirectory() as tmp:
            p=pathlib.Path(tmp)
            for data in (None,b"corrupt"):
                archive=p/"archive"
                if data:archive.write_bytes(data)
                with self.assertRaises(ValueError):m.extract_tool("gh",pins["gh"],archive,p/"out")
                self.assertFalse((p/"out").exists())
    def test_nonhosted_never_provisions(self):
        with patch.object(m.subprocess,"run") as run:
            with self.assertRaises(ValueError):m.provision({})
            run.assert_not_called()
    @unittest.skipUnless(os.environ.get("GE_FORGE_ACTUAL_ARCHIVES"),"actual archive bytes optional, no network")
    def test_actual_independently_pinned_archive_payloads(self):
        p=pathlib.Path(os.environ["GE_FORGE_ACTUAL_ARCHIVES"])
        pins=m.read_pins()
        with tempfile.TemporaryDirectory() as tmp:
            for tool in ("gh","glab"):
                actual=m.extract_tool(tool,pins[tool],p/(tool+".deb"),pathlib.Path(tmp)/tool)
                self.assertEqual(m.sha(actual),pins[tool]["sha256"])
if __name__=="__main__":unittest.main()
