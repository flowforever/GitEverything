import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

spec=importlib.util.spec_from_file_location("retained",Path(__file__).with_name("e2e-native-linux-retained.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class RetainedTest(unittest.TestCase):
    def test_archive_exact_and_tamper(self):
        elf=b"\x7fELF\x02\x01"+bytes(12)+b"\x3e\x00"+b"inert-test-not-executable"
        binaries={"gitdesktop":elf,"tauri-driver":elf,"test-config.json":m.CONFIG}
        fake={"sha":"1"*40};tools={"test":"exact"}
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"a.zip"
            def emit(items):
                with zipfile.ZipFile(p,"w") as z:
                    for k,v in items.items(): z.writestr(k,v)
                return m.sha(p.read_bytes())
            manifest=m.payload_manifest(fake,tools,binaries)
            files={**binaries,"manifest.json":json.dumps(manifest).encode()}
            digest=emit(files)
            self.assertEqual(m.archive_contents(p,digest,fake,tools)[0],manifest)
            for wrong, ctx, tc in [(files,{"sha":"2"*40},tools),(files,fake,{"test":"wrong"}),({**files,"gitdesktop":elf+b"tamper"},fake,tools),({**files,"extra":b"x"},fake,tools),({**files,"test-config.json":b"{}"},fake,tools)]:
                with self.assertRaises(ValueError): m.archive_contents(p,emit(wrong),ctx,tc)
            with self.assertRaises(ValueError): m.archive_contents(p,"0"*64,fake,tools)
    def test_stage_and_actual_launch_copy_pin_original_archive(self):
        elf=b"\x7fELF\x02\x01"+bytes(12)+b"\x3e\x00"+b"inert"
        binaries={"gitdesktop":elf,"tauri-driver":elf,"test-config.json":m.CONFIG}
        ctx={"sha":"1"*40}; toolchain={"mock":"test"}
        with tempfile.TemporaryDirectory() as d, patch.object(m,"scope",return_value=ctx), patch.object(m,"tools",return_value=toolchain):
            root=Path(d); archive=root/"a.zip"; stage=root/"stage"
            manifest=m.payload_manifest(ctx,toolchain,binaries)
            with zipfile.ZipFile(archive,"w") as z:
                for name, value in {**binaries,"manifest.json":json.dumps(manifest).encode()}.items():z.writestr(name,value)
            digest=m.sha(archive.read_bytes())
            m.consume(archive,digest,stage)
            m.check_stage(stage,archive,digest)
            m.check_launch(stage,archive,digest)
            # A coherent replacement of both executable and manifest may
            # look self-consistent but must not match the original archive.
            altered={**binaries,"gitdesktop":elf+b"changed"}
            p=stage/"gitdesktop";p.chmod(0o700);p.write_bytes(altered["gitdesktop"]);p.chmod(0o500)
            p=stage/"manifest.json";p.chmod(0o600);p.write_text(json.dumps(m.payload_manifest(ctx,toolchain,altered)));p.chmod(0o400)
            with self.assertRaises(ValueError):m.check_stage(stage,archive,digest)
            with self.assertRaises(ValueError):m.check_launch(stage,archive,digest)

    def test_exact_actual_build_config(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(m.os.environ,{"RUNNER_TEMP":d}):
            p=Path(d)/"ge-native-retained-config.json"
            p.write_bytes(m.CONFIG)
            self.assertEqual(m.read_fixed_config(p),m.CONFIG)
            q=Path(d)/"other.json";q.write_bytes(m.CONFIG)
            with self.assertRaises(ValueError):m.read_fixed_config(q)
            p.write_bytes(m.CONFIG+b" ")
            with self.assertRaises(ValueError):m.read_fixed_config(p)
            p.unlink();p.symlink_to(q)
            with self.assertRaises(ValueError):m.read_fixed_config(p)
    def test_workflow_scope_and_retention_order(self):
        src=Path(m.WORKFLOW).read_text()
        old=m.command("git","show",m.PARENT+":"+m.WORKFLOW).decode()
        guard="(github.event_name != 'workflow_dispatch' || github.ref_name != '"+m.BRANCH+"')"
        prefix,section=src.split("  current-linux-retained:\n")
        self.assertEqual(prefix.replace("    if: ${{ "+guard+" }}\n","",1).replace(guard+" && ",""),old)
        self.assertEqual(prefix.count(guard),10)
        self.assertEqual(section.count("pnpm tauri build"),1)
        self.assertLess(section.index("Upload immutable native test executable"),section.index("Authenticate exact uploaded artifact"))
        self.assertLess(section.index("Authenticate exact uploaded artifact"),section.index("bash scripts/e2e-native-linux.sh"))
        self.assertNotIn("--bundle",section)
    def test_scope_rejects_local(self):
        with patch.dict(m.os.environ,{},clear=True):
            with self.assertRaises(ValueError):m.scope()

if __name__=="__main__": unittest.main()
