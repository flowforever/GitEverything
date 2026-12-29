"""Offline exact retained #370 receipt and unchanged fixture negatives."""
import hashlib, importlib.util, io, json, pathlib, unittest, zipfile
from unittest.mock import patch
from types import SimpleNamespace
p=pathlib.Path(__file__).with_name('e2e-post370-retained-dmg.py');spec=importlib.util.spec_from_file_location('retained370',p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def build(self,value,name=m.MEMBER):
        b=json.dumps(value,sort_keys=True).encode();out=io.BytesIO()
        with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED) as z:z.writestr(name,b)
        raw=out.getvalue();return raw,dict(ART_BYTES=len(raw),ART_SHA=m.sha(raw),MEMBER_BYTES=len(b),MEMBER_SHA=m.sha(b))
    def test_receipt_and_semantic_negative(self):
        prior={k:False for k in ('caseAdmitted','nativeCredit','freshDmgFixtureRun','releaseVerified')};prior['actualReadOnlyMountAndDetach']=True
        v=m.expected_prior(prior);raw,pins=self.build(v)
        with patch.multiple(m,**pins):
            self.assertEqual(m.receipt(raw,prior),v)
            with self.assertRaises(ValueError):m.receipt(raw+b'corrupt',prior)
        for change in ({'currentTree':'0'*40},{'nativeCredit':True},{'currentRun':'1'},{'currentJob':'foreign'}):
            raw,pins=self.build({**v,**change})
            with patch.multiple(m,**pins),self.assertRaises(ValueError):m.receipt(raw,prior)
        raw,pins=self.build(v,'foreign.json')
        with patch.multiple(m,**pins),self.assertRaises(ValueError):m.receipt(raw,prior)
    def test_native_fixture_bytes_and_both_parent_deltas(self):
        old=b'old prefix\n  signed-macos-dmg-fixture:\n    unchanged\n';new=b'new prefix\n  signed-macos-dmg-fixture:\n    unchanged\n';scope=SimpleNamespace(git=lambda root,*args:old if args[-1].startswith(m.BASE) else new)
        with patch.object(m.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as s:m.unchanged(pathlib.Path('.'),scope,'current');self.assertEqual(s.call_count,2)
        for failures in ((1,0),(0,1)):
            with patch.object(m.subprocess,'run',side_effect=[SimpleNamespace(returncode=n) for n in failures]),self.assertRaises(ValueError):m.unchanged(pathlib.Path('.'),scope,'current')
        bad=SimpleNamespace(git=lambda root,*args:old if args[-1].startswith(m.BASE) else new+b'changed')
        with self.assertRaises(ValueError):m.unchanged(pathlib.Path('.'),bad,'current')
if __name__=='__main__':unittest.main(verbosity=2)
