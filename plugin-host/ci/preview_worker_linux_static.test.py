"""Offline policy checks only; the native Rust shim/Worker build remains unrun."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import contextlib,io,subprocess
import preview_worker_linux_static as m
class Static(unittest.TestCase):
    def test_exact_parser_bytes_targets_and_flags(self):
        root=Path(__file__).resolve().parents[2]
        self.assertEqual(m.sha(root/m.PARSER),m.PARSER_SHA)
        for arch in ("x86_64","aarch64"):
            self.assertEqual(m.targets(arch),(arch+"-unknown-linux-gnu",arch+"-unknown-linux-musl"))
        self.assertIn("target-feature=+crt-static",m.FLAGS)
        self.assertIn("relocation-model=static",m.FLAGS)
        self.assertIn("link-arg=-no-pie",m.FLAGS)
        self.assertIn("link-arg=-static",m.FLAGS)
        with self.assertRaises(ValueError):m.targets("foreign")
    def test_no_ambient_compilers_or_flags(self):
        m.check_env({"PATH":"/usr/bin"})
        for k in ("RUSTFLAGS","CARGO_ENCODED_RUSTFLAGS","CC","CFLAGS","LD_PRELOAD","CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER","CARGO_PROFILE_RELEASE_LTO","CC_aarch64_unknown_linux_musl"):
            with self.assertRaises(ValueError):m.check_env({k:"foreign"})
    def test_shim_inherits_exact_parent_import_and_compiles_before_worker(self):
        root=Path(__file__).resolve().parents[2]
        self.assertIn("use std::io::SeekFrom;",(root/m.SHIM).read_text())
        self.assertIn("SeekFrom::Start",(root/m.PARSER).read_text())
        code=(root/"plugin-host/ci/preview_worker_linux_static.py").read_text()
        self.assertLess(code.index("shim=compile_inspector(root,output,env)"),code.index("run(argv,root,cargo_env)"))
        with tempfile.TemporaryDirectory() as d:
            output=Path(d);stderr=io.StringIO()
            error=subprocess.CalledProcessError(1,["rustc"],stderr="error[E0433]: use of undeclared type `SeekFrom`\n --> /private/secret/path:3:4\nsecret token text")
            with patch.object(m,"run",side_effect=error),contextlib.redirect_stderr(stderr),self.assertRaises(subprocess.CalledProcessError):
                m.compile_inspector(root,output,{})
            self.assertIn("error[E0433]: use of undeclared type `SeekFrom`",stderr.getvalue())
            self.assertNotIn("/private/",stderr.getvalue());self.assertNotIn("secret token text",stderr.getvalue())
    @unittest.skipIf(os.name!="posix","POSIX held fd policy")
    def test_held_rejects_alias_or_short_before_runner(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve();f=root/"fixture";f.write_bytes(b"bad");f.chmod(0o755)
            with self.assertRaises(ValueError):m.held(f,root/"never", "x86_64",4096,root,{})
            f.write_bytes(bytes(128));a=root/"alias";a.symlink_to(f)
            with self.assertRaises(ValueError):m.held(a,root/"never","x86_64",4096,root,{})
    def test_exact_script_insertion_and_no_alternative_flags(self):
        import preview_worker_linker_layout as q
        default="SECTIONS {\n"+q.SENTINEL+"\n DATA_SEGMENT_RELRO_END\n}\n"
        padded=q.pad_script(default)
        self.assertEqual(padded.replace(q.SENTINEL+"\n"+q.PAD,q.SENTINEL),default)
        for bad in (default.replace(q.SENTINEL,""),default+q.SENTINEL,padded):
            with self.assertRaises(ValueError):q.pad_script(bad)
        code=Path(m.__file__).read_text()
        self.assertLess(code.index("layout.preflight("),code.index("run(argv,root,cargo_env)"))
        self.assertNotIn("norelro",code)
        self.assertIn("link-arg=-Wl,-z,relro",m.FLAGS)
        self.assertIn("link-arg=-Wl,-z,noexecstack",m.FLAGS)
        self.assertIn("link-arg=-Wl,-z,now",m.FLAGS)
    def test_foreign_toolchain_before_any_inert_or_worker_compilation(self):
        import preview_worker_linker_layout as q
        with patch.object(q,"run") as runner,self.assertRaises(ValueError):
            q.preflight(None,None,"x86_64",{},None,"foreign", "")
        runner.assert_not_called()
if __name__=="__main__":unittest.main()
