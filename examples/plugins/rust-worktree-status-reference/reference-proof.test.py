import importlib.util,struct,unittest
from pathlib import Path
s=importlib.util.spec_from_file_location('proof',Path(__file__).with_name('reference-proof.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Proof(unittest.TestCase):
    def test_independent_fixed_typed_fixture_and_foreign_worker_reply(self):
        q,r=m.exact_status_fixture();guest=b'\0asm\x0d\0\x01\0';export=f'request {q.hex()}\nresult {r.hex()}\n'.encode();frame=m.worker_request(guest,q)
        raw=b'GEWASM1R'+frame[8:104]+b'\0'+struct.pack('>I',len(r))+r
        self.assertEqual(m.verify_parity(guest,export,raw,r)['sharedTypedStatus'],'dirty')
        for altered in [raw+b'x',raw[:8]+b'z'+raw[9:],raw[:-1]+b'\0']:
            with self.assertRaises(ValueError):m.verify_parity(guest,export,altered,r)
        with self.assertRaises(ValueError):m.verify_parity(guest,export,raw,r[:-1]+b'\0')
        with self.assertRaises(ValueError):m.verify_parity(guest,export+b'foreign\n',raw,r)
    def test_exact_per_os_architecture_no_wrong_target_substitution(self):
        for target,(kind,code) in m.TARGETS.items():
            b=bytearray(128)
            if kind=='elf':b[:6]=b'\x7fELF\x02\x01';struct.pack_into('<H',b,18,code)
            elif kind=='pe':b[:2]=b'MZ';struct.pack_into('<I',b,60,64);b[64:68]=b'PE\0\0';struct.pack_into('<H',b,68,code);struct.pack_into('<H',b,88,0x20b)
            else:b[:4]=b'\xcf\xfa\xed\xfe';struct.pack_into('<I',b,4,code)
            pins=m.artifact_pins('a'*40,'b'*40,b'\0asm\x0d\0\x01\0',b,target,'c'*64);self.assertEqual(pins['sidecar']['target'],target)
            for other in m.TARGETS:
                if other!=target:
                    with self.assertRaises(ValueError):m.native_format(b,other)
if __name__=='__main__':unittest.main()
