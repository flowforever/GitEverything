import importlib.util
import json
import pathlib
import struct
import tempfile
import unittest

spec=importlib.util.spec_from_file_location("producer",pathlib.Path(__file__).with_name("plugin-worktree-reference-producer.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)

def log():
    chunks=[p.TESTS[:2],p.TESTS[2:5],p.TESTS[5:]]
    return "\n".join(line for c in chunks for line in [f"running {len(c)} tests",*[f"test {n} ... ok" for n in c],f"test result: ok. {len(c)} passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s"])

def elf():
    b=bytearray(64);b[:6]=b"\x7fELF\x02\x01";struct.pack_into("<H",b,18,62);return bytes(b)

class Guards(unittest.TestCase):
    def test_exact_named_roster(self):
        self.assertEqual(p.exact_tests(log())["passed"],8)
        self.assertEqual(p.exact_tests(log().replace("\n","\r\n"))["actualFixedNativeChildTests"],3)
        for bad in (log().replace(p.TESTS[0],p.TESTS[1]),log().replace("... ok","... ignored",1),log().replace("0 failed","1 failed",1),log().replace("running 2 tests","running 1 test",1)):
            with self.assertRaises(ValueError):p.exact_tests(bad)

    def test_fixture_producer_hash_and_no_parity_authority(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d).resolve()
            (root/"reference-tests.log").write_text(log())
            for name in ("ge-worktree-status-sidecar","ge-plugin-host","export_fixture"):(root/name).write_bytes(elf())
            (root/"guest.core.wasm").write_bytes(b"\0asm\x01\0\0\0")
            (root/"guest.component.wasm").write_bytes(b"\0asm\x0d\0\x01\0")
            r=p.validate_output(root,"linux","a"*40,"b"*40,"c"*64,p.TARGETS["linux"])
            self.assertEqual(r["nativeBinaries"]["ge-plugin-host"]["sha256"],p.proof.sha(elf()))
            self.assertFalse(r["actualCrossPlatformComponentSidecarParity"]);self.assertFalse(r["productionAuthority"])
            self.assertTrue(r["producerArtifactIdentityOnly"])
            with self.assertRaises(ValueError):p.validate_output(root,"windows","a"*40,"b"*40,"c"*64,p.TARGETS["linux"])
            (root/"guest.component.wasm").write_bytes(b"\0asm\x01\0\0\0")
            with self.assertRaises(ValueError):p.validate_output(root,"linux","a"*40,"b"*40,"c"*64,p.TARGETS["linux"])

    def test_windows_acl_owner_and_exact_unchanged_receipt(self):
        acl={"schemaVersion":1,"tokenUserSid":"S-1-5-21-42-500","ownerSid":"S-1-5-21-42-500",
             "protectedDacl":True,"canonicalDacl":True,"ownerFullControl":True,"onlyOneRule":True,
             "childInheritance":True,"noReparse":True,"existingPathRefused":True,"syntheticOnly":True}
        raw=json.dumps(acl).encode()
        self.assertEqual(p.verify_windows_acl(raw,raw),p.proof.sha(raw))
        for bad in (dict(acl,ownerSid="S-1-5-32-544"),dict(acl,protectedDacl=False),
                    dict(acl,noReparse=1),dict(acl,existingPathRefused=False),dict(acl,schemaVersion=True),dict(acl,extra=True)):
            data=json.dumps(bad).encode()
            with self.assertRaises(ValueError):p.verify_windows_acl(data,data)
        data=raw.replace(b'"schemaVersion": 1',b'"schemaVersion": 1, "schemaVersion": 1')
        with self.assertRaises(ValueError):p.verify_windows_acl(data,data)
        with self.assertRaises(ValueError):p.verify_windows_acl(raw,raw+b" ")

    def test_wrong_native_architecture_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d).resolve()
            (root/"reference-tests.log").write_text(log())
            b=bytearray(elf());struct.pack_into("<H",b,18,183)
            (root/"ge-worktree-status-sidecar").write_bytes(bytes(b))
            with self.assertRaises(ValueError):p.validate_output(root,"linux","a"*40,"b"*40,"c"*64,p.TARGETS["linux"])

if __name__=="__main__":unittest.main()
