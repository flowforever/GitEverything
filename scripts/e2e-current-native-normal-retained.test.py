import importlib.util
import io,json,zipfile,unittest
from pathlib import Path
P=Path(__file__).with_name("e2e-current-native-normal-retained.py")
S=importlib.util.spec_from_file_location("normal",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
class TestNormal(unittest.TestCase):
 def raw(self):return (json.dumps(M.EXPECTED,sort_keys=True,separators=(",",":"))+"\n").encode()
 def test_exact_manifest(self):self.assertEqual(M.verify_manifest(self.raw()),M.EXPECTED)
 def test_tampered_manifest(self):
  for raw in (self.raw()+b" ",b'{"quarantineOnly":true}'):
   with self.assertRaises(ValueError):M.verify_manifest(raw)
 def test_runtime_exact(self):self.assertTrue(M.compare_runtime(dict(M.EXPECTED["runtime"]))["qualified"])
 def test_runtime_mismatch(self):
  actual=dict(M.EXPECTED["runtime"]);actual["dpkgRosterSha256"]="0"*64
  self.assertEqual(M.compare_runtime(actual)["mismatchedFields"],["dpkgRosterSha256"]);self.assertFalse(M.compare_runtime(actual)["qualified"])
 def test_runtime_unknown(self):
  with self.assertRaises(ValueError):M.compare_runtime({})
 def test_duplicate_manifest_keys(self):
  with self.assertRaises(ValueError):M.pairs([("x",1),("x",2)])
 def test_zip_shape(self):
  for members in (["manifest.json","gitdesktop","tauri-driver"],["manifest.json","gitdesktop","tauri-driver","../test-config.json"],["manifest.json","gitdesktop","tauri-driver","test-config.json"]):
   out=io.BytesIO()
   with zipfile.ZipFile(out,"w") as z:
    for n in members:z.writestr(n,b"a")
   with zipfile.ZipFile(out) as z:
    with self.assertRaises(ValueError):M.rows(z)
 def test_runtime_field_type(self):
  actual=dict(M.EXPECTED["runtime"]);actual["pnpm"]=True
  self.assertEqual(M.compare_runtime(actual)["mismatchedFields"],["pnpm"])
if __name__=="__main__":unittest.main()
