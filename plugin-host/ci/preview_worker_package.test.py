"""Synthetic non-executable header fixtures; verifies metadata only."""
import importlib.util
import os
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("pack", Path(__file__).with_name("preview_worker_package.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def header(os_name, arch):
    b = bytearray(128)
    if os_name == "linux":
        b[:7] = b"\x7fELF\x02\x01\x01"
        struct.pack_into("<HHI", b, 16, 2, {"x86_64": 62, "aarch64": 183}[arch], 1)
    elif os_name == "macos":
        struct.pack_into("<IIII", b, 0, 0xFEEDFACF, {"x86_64": 0x01000007, "aarch64": 0x0100000C}[arch], 0, 2)
    else:
        b[:2] = b"MZ"
        struct.pack_into("<I", b, 0x3c, 64)
        b[64:68] = b"PE\0\0"
        struct.pack_into("<H", b, 68, {"x86_64": 0x8664, "aarch64": 0xAA64}[arch])
        struct.pack_into("<HHH", b, 84, 2, 2, 0x20B)
    return bytes(b)


class PackageGuards(unittest.TestCase):
    def test_actual_committed_lock_resolver_identity(self):
        self.assertEqual(len(m.verify_lock(m.ROOT)), 138)
        self.assertEqual(m.file_sha(m.ROOT/"plugin-host/Cargo.lock"), m.LOCK)
        self.assertNotEqual(m.LOCK_PROOF["archiveSha256"], m.LOCK)
        self.assertEqual(m.INITIAL_LOCK_PROOF["lockSha256"],m.INITIAL_LOCK)
        self.assertNotEqual(m.INITIAL_LOCK,m.LOCK)
        self.assertFalse(m.LOCK_PROOF["releaseBuild"]);self.assertFalse(m.LOCK_PROOF["deploymentAuthenticated"])

    def test_six_thin_headers_and_fixed_worker_names(self):
        for os_name, arch in m.TARGETS:
            b = header(os_name, arch)
            self.assertTrue(m.header_ok(os_name, arch, b))
            for other_os, other_arch in m.TARGETS:
                if (other_os, other_arch) != (os_name, arch):
                    self.assertFalse(m.header_ok(other_os, other_arch, b))
            self.assertFalse(m.header_ok(os_name, arch, b[:16]))
            self.assertEqual(m.fixed_name(os_name, arch),
                             f"ge-plugin-host-{os_name}-{arch}"+(".exe" if os_name=="windows" else ""))
        self.assertFalse(m.header_ok("macos", "aarch64", b"\xca\xfe\xba\xbe"+bytes(124)))
        with self.assertRaises(ValueError): m.fixed_name("../windows", "x86_64")

    def test_manifest_exact_rust_contract_and_input_binding(self):
        # Windows file modes are not POSIX executable bits. Exercise
        # the same manifest contract with a synthetic native PE there.
        # On POSIX retain the Linux mode test and also exercise the
        # exact inert Windows header and manifest (no execution claim).
        cases=[("windows","x86_64")]
        if os.name!="nt":cases.append(("linux","aarch64"))
        for platform,arch in cases:
            with self.subTest(platform=platform),tempfile.TemporaryDirectory() as d:
                root = Path(d).resolve()
                path = root/("fixture.exe" if platform == "windows" else "fixture")
                path.write_bytes(header(platform, arch))
                if platform != "windows":
                    path.chmod(0o755)
                identity = {"appIdentifier": m.ID, "bundleVersion": "3.32.1", "sourceVersion": "0.14.0",
                            "channel": "refactor-preview", "platform": platform, "arch": arch}
                proof = m.worker_manifest(identity, path, platform, arch)
                self.assertEqual(set(proof), {"appIdentifier","bundleVersion","sourceVersion","appManifestSha256",
                    "workerVersion","workerLockSha256","platform","arch","abi","requestMagic","responseMagic",
                    "relativePath","bytes","binarySha256"})
                self.assertEqual(proof["appManifestSha256"], m.sha(m.canonical(identity)))
                self.assertEqual(proof["relativePath"], "workers/ge-plugin-host-windows-x86_64.exe" if platform == "windows" else "workers/ge-plugin-host-linux-aarch64")
                self.assertEqual(proof["binarySha256"], m.sha(path.read_bytes()))
                self.assertEqual((proof["abi"], proof["requestMagic"], proof["responseMagic"]), ("1.0.0","GEWASM1Q","GEWASM1R"))
                for bad in ({"appIdentifier":"foreign"}, {"channel":"stable"}, {"arch":"aarch64" if arch == "x86_64" else "x86_64"}):
                    with self.assertRaises(ValueError):m.worker_manifest(dict(identity, **bad), path, platform,arch)
                path.write_bytes(header("macos", "aarch64"))
                with self.assertRaises(ValueError):m.worker_manifest(identity, path, platform,arch)

    @unittest.skipIf(os.name == "nt", "POSIX link policy fixture")
    def test_redirected_and_linked_payload_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d).resolve()
            p=root/"worker";p.write_bytes(b"x")
            link=root/"alias";link.symlink_to(p)
            with self.assertRaises(ValueError):m.regular(link)
            link.unlink();os.link(p,link)
            with self.assertRaises(ValueError):m.regular(p)

    @unittest.skipIf(os.name=="nt","POSIX synthetic Cargo output hardlinks")
    def test_exact_cargo_source_hardlink_copy_and_negatives(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve();target="x86_64-unknown-linux-musl"
            exe=root/"cargo-target"/target/"release/ge-plugin-host";exe.parent.mkdir(parents=True)
            exe.write_bytes(header("linux","x86_64"));exe.chmod(0o755)
            alias=exe.parent/"known-cargo-link";os.link(exe,alias)
            staged=root/"staged";n,h=m.copy_cargo_output(exe,staged,root,target,"linux")
            self.assertEqual(staged.stat().st_nlink,1);self.assertEqual(n,128);self.assertEqual(h,m.sha(exe.read_bytes()))
            with self.assertRaises(ValueError):m.copy_cargo_output(exe,staged,root,target,"linux")
            self.assertTrue(staged.exists())
            extra=exe.parent/"third";os.link(exe,extra)
            with self.assertRaises(ValueError):m.copy_cargo_output(exe,root/"bad",root,target,"linux")
            extra.unlink();actual=os.read;state={"changed":False}
            def mutate(fd,n):
                b=actual(fd,n)
                if b and not state["changed"]:
                    state["changed"]=True;exe.write_bytes(b"x"*128)
                return b
            with patch.object(m.os,"read",side_effect=mutate):
                with self.assertRaises(ValueError):m.copy_cargo_output(exe,root/"changed",root,target,"linux")
            self.assertFalse((root/"changed").exists())
            os.link(staged,root/"stage-alias")
            with self.assertRaises(ValueError):m.regular(staged)

    def test_exact_preview_identity_rejects_stable_or_foreign_source(self):
        config={"identifier":m.ID,"productName":m.NAME,"mainBinaryName":m.BIN,"version":"3.32.1",
                "plugins":{"updater":{"endpoints":[]}},"bundle":{"createUpdaterArtifacts":False}}
        source="a"*40;tree="b"*40
        build={"commit":source,"channel":"refactor-preview","identifier":m.ID,"binary":m.BIN,"productName":m.NAME,
               "updaterEnabled":False,"externalRegistrationsEnabled":False,"stableRelease":False,"previewGeneration":5,"sourceCiRun":52478968251,"fullSourceGate":False,"platformScope":"windows-x64-differential-preview","excludedPlatforms":["linux","macos","windows-arm64"],"windowsDifferentialNativeProof":True,"fullWindowsRegression":False,"armRuntimeVerified":False,"physicalCoexistenceVerified":False,
               "version":"3.32.1","baseVersion":"0.14.0","runNumber":233,"runAttempt":1}
        args=(m.ROOT,config,build,source,tree,"windows","x86_64","c"*64)
        proof=m.app_identity(*args)
        self.assertEqual(proof["appConfigSha256"],"c"*64)
        self.assertEqual(proof["sourceTree"],tree)
        for changes in ({"stableRelease":True},{"externalRegistrationsEnabled":True},{"commit":"d"*40},{"baseVersion":"9.9.9"},{"previewGeneration":4},{"sourceCiRun":1},{"fullSourceGate":True},{"excludedPlatforms":[]},{"armRuntimeVerified":True},{"windowsDifferentialNativeProof":False},{"fullWindowsRegression":True}):
            with self.assertRaises(ValueError):m.app_identity(m.ROOT,config,dict(build,**changes),*args[3:])
        with self.assertRaises(ValueError):m.app_identity(m.ROOT,dict(config,identifier="stable"),build,*args[3:])


if __name__ == "__main__":
    unittest.main()
