"""Actual native host compilation and held-FD acceptance/rejection, no Worker execution."""
import os
from pathlib import Path
import struct
import subprocess
import tempfile
import unittest
import preview_worker_linux_static as m

class NativeInspector(unittest.TestCase):
    def test_exact_compiled_inspector(self):
        root=Path(__file__).resolve().parents[2]
        env=dict(os.environ)
        with tempfile.TemporaryDirectory() as d:
            temp=Path(d).resolve()
            inspector=temp/"static-elf-inspector"
            m.compile_inspector(root,inspector,env)
            # Hand-authored ELF metadata only; no runnable program or payload.
            b=bytearray(512)
            b[:7]=b"\x7fELF\x02\x01\x01"
            struct.pack_into("<HHIQQQIHHHHHH",b,16,2,62,1,0x400100,64,0,0,64,56,2,0,0,0)
            struct.pack_into("<IIQQQQQQ",b,64,1,5,0,0x400000,0,512,512,65536)
            struct.pack_into("<IIQQQQQQ",b,120,0x6474e551,6,0,0,0,0,0,0)
            fixture=temp/"synthetic-layout"
            fixture.write_bytes(b)
            fixture.chmod(0o755)
            for page in (4096,8192,16384,32768,65536):
                receipt=m.held(fixture,inspector,"x86_64",page,root,env)
                self.assertEqual(receipt["pageSize"],page)
                self.assertEqual(receipt["sha256"],m.sha(fixture))
                self.assertTrue(receipt["strictStaticElfLayout"])
            with self.assertRaises(subprocess.CalledProcessError):
                m.held(fixture,inspector,"aarch64",4096,root,env)
            for offset,value in ((120,2),(68,7),(124,7)):
                rejected=bytearray(b)
                struct.pack_into("<I",rejected,offset,value)
                fixture.write_bytes(rejected)
                with self.assertRaises(subprocess.CalledProcessError):
                    m.held(fixture,inspector,"x86_64",4096,root,env)

if __name__=="__main__":unittest.main()
