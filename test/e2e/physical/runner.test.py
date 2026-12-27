"""Local synthetic helper tests; never physical acceptance."""
import hashlib
import shutil
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
import fixture
import runner


class RunnerTest(unittest.TestCase):
    def test_approval_os_and_exact_roster(self):
        runner.roster()
        with self.assertRaises(RuntimeError):runner.platform_guard("macos",False)
        with patch("runner.platform.system",return_value="Linux"), patch("runner.platform.machine",return_value="x86_64"):
            with self.assertRaises(RuntimeError):runner.platform_guard("macos",True)
            with self.assertRaises(RuntimeError):runner.platform_guard("linux",False)
            self.assertEqual(runner.platform_guard("linux",True)["arch"],"x86_64")
        with patch("runner.platform.system",return_value="Linux"), patch("runner.platform.machine",return_value="arm64"):
            with self.assertRaises(RuntimeError):runner.platform_guard("linux",True)
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(RuntimeError):runner.verify_assets(Path(d).resolve(),"macos")

    def test_fixture_only_real_tray_edits(self):
        root=fixture.create()
        try:
            a=fixture.snapshot(root)
            self.assertEqual(runner.compare_snapshots(a,a,"GE-NAT-001"),[])
            with self.assertRaises(RuntimeError):runner.compare_snapshots(a,a,"GE-NAT-002",True)
            fixture.tray_edit(root,"recent")
            b=fixture.snapshot(root)
            self.assertEqual(runner.compare_snapshots(a,b,"GE-NAT-002"),["recent"])
            with self.assertRaises(RuntimeError):runner.compare_snapshots(a,b,"GE-NAT-001")
            fixture.tray_edit(root,"active")
            b=fixture.snapshot(root)
            self.assertEqual(set(runner.compare_snapshots(a,b,"GE-NAT-002",True)),{"active","recent"})
            b["repos"]["active"]["indexEntries"]="wrong"
            with self.assertRaises(RuntimeError):runner.compare_snapshots(a,b,"GE-NAT-002")
        finally:shutil.rmtree(root)

    def test_index_refuses_extra_files(self):
        with tempfile.TemporaryDirectory() as d:
            target=Path(d).resolve();(target/"raw").mkdir()
            (target/"raw/synthetic.png").write_bytes(b"not physical evidence")
            self.assertEqual(runner.index(target)[0]["sha256"],hashlib.sha256(b"not physical evidence").hexdigest())
            (target/"unexpected.exe").write_bytes(b"x")
            with self.assertRaises(RuntimeError):runner.index(target)

    def test_structure_only_requires_complete_steps_and_independent_reviewer(self):
        root=fixture.create()
        try:
            t=root/"evidence/GE-NAT-001";t.mkdir();(t/"raw").mkdir()
            proof={"release":{"assets":[{"asset":"synthetic","sha256":"0"*64,"bytes":1}]}}
            info={"platform":"macos","operator":"fixture-op","device":{"osVersion":"synthetic","arch":"arm64"}}
            runner.write(t/"package-proof.json",proof)
            shutil.copyfile(root/fixture.MANIFEST,t/"fixture-manifest.json")
            snapshot=fixture.snapshot(root);runner.write(t/"before.json",snapshot);runner.write(t/"after.json",snapshot)
            template=runner.load(runner.TEMPLATE)
            c=next(x for x in template["cells"] if x["caseId"]=="GE-NAT-001" and x["platform"]=="macos")
            c.update(operator="fixture-op",result="passed",startedAtUtc="2026-12-27T00:00:00Z",finishedAtUtc="2026-12-27T00:01:00Z",baselineAsset={"name":"synthetic","sha256":"0"*64,"bytes":1,"proof":"package-proof.json"},fixtureManifest="fixture-manifest.json",beforeSnapshot="before.json",afterSnapshot="after.json",normalLaunchVersion="0.15.111",osTrustObserved=True,aboutEvidence="raw/synthetic.png",actualNativeContextMenuAndUninstallAttested=True)
            c["device"].update(physical=True,**{"class":"synthetic"},osVersion="synthetic",arch="arm64",input="synthetic")
            (t/"raw/synthetic.png").write_bytes(b"synthetic only")
            for s in c["steps"]:s.update(result="passed",observed="synthetic only",evidence=["raw/synthetic.png"])
            c["artifactIndex"]=runner.index(t)
            r={"schemaVersion":1,"baseline":template["baseline"],"cell":c}
            self.assertFalse(runner.validate_candidate(r,t,info,proof)["physicalVerified"])
            with self.assertRaises(RuntimeError):runner.validate_candidate(r,t,info,proof,True)
            c["independentReviewer"]={"id":"fixture-op","decision":"verified","reason":"synthetic","at":"2026-12-27T00:02:00Z"}
            with self.assertRaises(RuntimeError):runner.validate_candidate(r,t,info,proof,True)
            c["independentReviewer"]["id"]="fixture-reviewer"
            self.assertFalse(runner.validate_candidate(r,t,info,proof,True)["caseAdmitted"])
            c["steps"][0]["result"]="partial"
            with self.assertRaises(RuntimeError):runner.validate_candidate(r,t,info,proof,True)
            c["steps"][0]["result"]="passed";c["steps"][0]["evidence"]=["../outside.png"]
            with self.assertRaises(RuntimeError):runner.validate_candidate(r,t,info,proof,True)
            c["steps"][0]["evidence"]=["raw/synthetic.png"];(t/"raw/synthetic.png").write_bytes(b"changed")
            with self.assertRaises(RuntimeError):runner.validate_candidate(r,t,info,proof,True)
        finally:shutil.rmtree(root)

if __name__=="__main__":unittest.main()
