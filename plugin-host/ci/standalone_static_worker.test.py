"""Offline recipe/source/held-file negatives; not Worker or native parser execution."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

spec=importlib.util.spec_from_file_location("recipe",Path(__file__).with_name("standalone_static_worker.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class Guards(unittest.TestCase):
    def test_exact_source_pins(self):
        self.assertEqual(m.git("rev-parse",m.SOURCE+"^{tree}"),m.TREE)
        self.assertEqual(m.digest(m.ROOT/"plugin-host/Cargo.lock"),m.LOCK)
        self.assertEqual(m.digest(m.ROOT/"plugin-host/Cargo.toml"),m.MANIFEST)
        self.assertEqual(m.digest(m.ROOT/m.PARSER),m.PARSER_SHA)
        self.assertEqual((m.ROOT/"plugin-host/Cargo.lock").stat().st_size,34071)
    def test_exact_override_rejections(self):
        for key in ("RUSTFLAGS","CARGO_ENCODED_RUSTFLAGS","RUSTC_WRAPPER","RUSTC_WORKSPACE_WRAPPER","CARGO_BUILD_TARGET","CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER","CARGO_PROFILE_RELEASE_LTO","RUSTC_BOOTSTRAP","CC_x86_64_unknown_linux_musl","LD_PRELOAD","CFLAGS","RUSTUP_DIST_SERVER","TAURI_SIGNING_PRIVATE_KEY","REALGCC"):
            with self.subTest(key=key),self.assertRaises(ValueError):m.reject_overrides({key:"foreign"})
        m.reject_overrides({"HOME":"/home/runner","CARGO_HOME":"/ignored","RUSTUP_HOME":"/ignored"})
    def test_hold_identity_and_copy_negatives(self):
        with tempfile.TemporaryDirectory() as root:
            root=Path(root).resolve();p=root/"image";p.write_bytes(b"synthetic")
            fd,key=m.held(p)
            try:
                self.assertEqual(m.held_hash(fd,key),{"size":9,"sha256":m.sha(b"synthetic")})
                p.write_bytes(b"changed")
                with self.assertRaises(ValueError):m.held_hash(fd,key)
            finally:os.close(fd)
            link=root/"alias";link.symlink_to(p)
            with self.assertRaises(ValueError):m.held(link)
            link.unlink();os.link(p,link)
            with self.assertRaises(ValueError):m.held(p)
            with self.assertRaises(ValueError):m.held(root)
    def test_stage_copy_bounds_before_each_write(self):
        with tempfile.TemporaryDirectory() as root:
            root=Path(root).resolve();image=root/"image";image.write_bytes(b"1234")
            fd,key=m.held(image)
            try:
                stage=root/"exact";m.copy_held(fd,key,stage);self.assertEqual(stage.read_bytes(),b"1234")
                for name,reads,expected_prefix in (
                        ("growth_first",[b"12345"],b""),
                        ("growth_later",[b"12",b"345"],b"12"),
                        ("short",[b"12",b""],b"12")):
                    out=root/name
                    with self.subTest(name=name),mock.patch.object(m.os,"read",side_effect=reads):
                        with self.assertRaises(ValueError):m.copy_held(fd,key,out)
                    self.assertEqual(out.read_bytes(),expected_prefix)
            finally:os.close(fd)
    def test_no_build_without_hosted_dispatch(self):
        with self.assertRaises(ValueError):m.known_host_context({})
        proc=subprocess.run([sys.executable,"-B",str(Path(m.__file__)), "--run"],capture_output=True)
        self.assertNotEqual(proc.returncode,0)
        self.assertIn(b"not exact hosted standalone manual route",proc.stderr)
    def test_fixed_musl_only_reproduction_recipe(self):
        fetch,tree,build,flags,target=m.build_commands("/rust/cargo","/rust/rustc",Path("/private"))
        self.assertIn("--locked",fetch);self.assertIn("--offline",tree)
        for x in ("--frozen","--locked","--offline","--release",m.TARGET,"ge-plugin-host"):
            self.assertIn(x,build)
        self.assertIn("-Ctarget-feature=+crt-static",flags);self.assertIn("-Crelocation-model=static",flags)
        self.assertIn("-Clink-arg=-static",flags);self.assertIn("-Clink-arg=-no-pie",flags)
        self.assertTrue(any("separate-code" in x and "noexecstack" in x and "relro" in x for x in flags))
        self.assertFalse(any("norelro" in x for x in flags))
        self.assertEqual(target,Path("/private/fresh-target"))
    def test_only_original_parser_and_unsigned_flags(self):
        shim=(m.ROOT/m.SHIM).read_text()
        self.assertEqual(shim.count("@PARSER@"),1)
        self.assertIn("static_elf::inspect(&mut file, bytes, Arch::X86_64, page)",shim)
        self.assertIn("File::from_raw_fd(fd)",shim)
        source=Path(m.__file__).read_text()
        for needed in ("pass_fds=(fd,)","records[0]==records[1]","range(", '"deploymentReceiptCreated":False','"workerLaunched":False','"baselineAdmission":False','"osConfinementVerified":False'):
            if needed=="range(":continue
            self.assertIn(needed,source)
        for forbidden in ("ldd","--no-lock","-z,norelro","generate-lockfile","cargo tauri"):
            self.assertNotIn(forbidden,source)
        workflow=(m.ROOT/"plugin-host/ci/standalone-static-worker.yml").read_text()
        self.assertEqual(workflow.count("runs-on:"),1)
        self.assertIn("workflow_dispatch:",workflow)
        self.assertNotIn("push:",workflow)
        self.assertNotIn("release:",workflow)
if __name__=="__main__":unittest.main(verbosity=2)
