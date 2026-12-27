"""Synthetic negative tests for proof guard only; never native execution proof."""
import copy
import importlib.util
import pathlib
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

spec=importlib.util.spec_from_file_location("smoke",Path(__file__).with_name("e2e-packaged-macos-arm64-proof.py"))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


def chunk(kind,data):
    return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data)&0xffffffff)


def png(path,*,solid=False):
    w=h=220
    row=bytes([0])+bytes((0 if solid else (i%256) for i in range(w*3)))
    encoded=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(row*h))+chunk(b"IEND",b"")
    path.write_bytes(encoded)


class SmokeProof(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.shot=Path(self.temp.name)/"copied-app-arm64.png"
        png(self.shot)
        self.bundle="/owned/install/GitEverything.app"
        self.binary=self.bundle+"/Contents/MacOS/gitdesktop-flowforever"
        self.copy={"bundlePath":self.bundle,"executablePath":self.binary}
        self.runtime={
            "schemaVersion":1,"architectureProbe":"NSRunningApplication.executableArchitecture",
            "executingCPUType":m.CPU_ARM64,"executingArchitecture":"arm64","observerArchitecture":"arm64",
            "pid":314,"bundleId":m.BUNDLE_ID,"bundlePath":self.bundle,"executablePath":self.binary,
            "requestedLaunchAt":10.0,"actualLaunchAt":10.3,"observedAt":15.0,"stableAt":20.2,"exitedAt":22.0,
            "windowId":45,"windowOwnerPid":314,"windowLayer":0,"windowWidth":500.0,"windowHeight":400.0,
            "visibleWindowStable":True,"sameProcessValidatedBeforeQuit":True,"normalTerminateRequested":True,
            "exitReason":"exit","exitStatus":0,"applicationRetired":True,"ownedWindowGone":True,
            "screenshot":self.shot.name,
        }
    def tearDown(self):
        self.temp.cleanup()

    def test_valid_shape_is_only_synthetic_guard_test(self):
        self.assertEqual(m.validate_runtime(self.runtime,self.copy,self.shot)["width"],220)

    def test_refuses_slice_only_translated_wrong_pid_bundle_stale_and_owning_window(self):
        for key,value in [
            ("architectureProbe","lipo"),("executingCPUType",0x01000007),("executingArchitecture","x86_64"),
            ("observerArchitecture","x86_64"),("pid",-1),("windowOwnerPid",315),("windowId",0),
            ("windowLayer",1),("bundleId","wrong"),("executablePath","/wrong/path"),("bundlePath","/wrong/app"),
            ("actualLaunchAt",2),("stableAt",15.1),("visibleWindowStable",False),("sameProcessValidatedBeforeQuit",False),
            ("windowWidth",100),("observedAt",float("nan")),
        ]:
            with self.subTest(key=key):
                bad=dict(self.runtime,**{key:value})
                with self.assertRaises((ValueError,KeyError)):
                    m.validate_runtime(bad,self.copy,self.shot)

    def test_refuses_forced_signal_nonzero_or_lingering_exit(self):
        for key,value in [("exitReason","signal"),("normalTerminateRequested",False),("exitStatus",1),
                          ("exitStatus",False),("applicationRetired",False),("ownedWindowGone",False)]:
            with self.subTest(key=key),self.assertRaises(ValueError):
                m.validate_runtime(dict(self.runtime,**{key:value}),self.copy,self.shot)

    def test_refuses_wrong_missing_malformed_or_solid_screenshot(self):
        with self.assertRaises(ValueError):
            m.validate_runtime(dict(self.runtime,screenshot="wrong.png"),self.copy,self.shot)
        valid=self.shot.read_bytes()
        for bad in [valid[:24],valid+b"junk",valid[:40]+bytes([valid[40]^1])+valid[41:]]:
            self.shot.write_bytes(bad)
            with self.assertRaises((ValueError,zlib.error)):
                m.validate_runtime(self.runtime,self.copy,self.shot)
        png(self.shot,solid=True)
        with self.assertRaises(ValueError):
            m.validate_runtime(self.runtime,self.copy,self.shot)

    def test_wrong_host_refused_before_paths(self):
        with self.assertRaises(ValueError): m.paths({})
        with self.assertRaises(ValueError):
            m.paths({"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_ARCH":"X64"})

if __name__=="__main__":
    unittest.main()
