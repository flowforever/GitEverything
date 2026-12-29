"""Offline quarantine byte-copy and scope guards; no build or launch."""
import tempfile, unittest
from pathlib import Path
import preview_worker_quarantine as m
class Quarantine(unittest.TestCase):
    def test_copy_exact_and_refuse_symlink_hardlink_overwrite_oversize(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td).resolve();src=root/"source";src.write_bytes(b"abc");dst=root/"dest"
            self.assertEqual(m.copy_owned(src,dst,3),{"bytes":3,"sha256":m.stage.sha(b"abc")});self.assertEqual(dst.read_bytes(),b"abc")
            alias=root/"alias";alias.symlink_to(src)
            for p,dest,limit in ((alias,root/"never",3),(src,dst,3),(src,root/"never",2)):
                with self.assertRaises(ValueError):m.copy_owned(p,dest,limit)
            alias.unlink();m.os.link(src,alias)
            with self.assertRaises(ValueError):m.copy_owned(src,root/"never",3)
    def test_exact_package_roster_no_foreign_or_multiple(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td).resolve();d=root/"src-tauri/target/x86_64-unknown-linux-gnu/release/bundle/appimage";d.mkdir(parents=True)
            self.assertIsNone(m.package_path(root,"x86_64","3.1.2"))
            foreign=d/"GitEverything_3.1.2_amd64.AppImage";foreign.write_bytes(b"foreign")
            with self.assertRaises(ValueError):m.package_path(root,"x86_64","3.1.2")
            foreign.unlink();p=d/(m.stage.NAME+"_3.1.2_amd64.AppImage");p.write_bytes(b"fixture")
            self.assertEqual(m.package_path(root,"x86_64","3.1.2"),p)
            foreign.write_bytes(b"second")
            with self.assertRaises(ValueError):m.package_path(root,"x86_64","3.1.2")
    def test_only_failure_after_stage_and_explicit_nonadmission(self):
        root=Path(__file__).resolve().parents[2];w=(root/".github/workflows/push-preview.yml").read_text();s=Path(m.__file__).read_text()
        self.assertIn("failure() && (steps.worker_stage.outcome == 'success' || steps.worker_stage.outcome == 'failure')",w);self.assertIn("QUARANTINED-NOT-DELIVERABLE",w)
        for flag in ('"deliverable":False','"packageAdmission":False','"workerExecuted":False','"applicationLaunched":False','"productionAuthority":False'):self.assertIn(flag,s)
    def test_failed_layout_cannot_be_admitted_or_package(self):
        s=Path(m.__file__).read_text()
        self.assertIn('not (output/"unsigned-stage-evidence.json").exists()',s)
        self.assertIn('attempt["linuxStaticImage"]["strictStaticElfLayout"] is False',s)
        self.assertIn('not package_path(stage.ROOT,arch,config["version"])',s)
        self.assertIn('"stageCompleted":False',s)
        self.assertIn('files["worker-layout.ld"]["sha256"]==attempt["linuxStaticImage"]["linkerLayout"]["paddedScriptSha256"]',s)
if __name__=="__main__":unittest.main()
