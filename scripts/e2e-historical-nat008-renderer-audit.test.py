import copy,importlib.util,json,pathlib,unittest
P=pathlib.Path(__file__).with_name("e2e-historical-nat008-renderer-audit.py")
S=importlib.util.spec_from_file_location("nat008",P);m=importlib.util.module_from_spec(S);S.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_exact_marker(self):
  p=m.proof();v=[p["modes"][x]["result"]["actualMarkers"][0] for x in ("frozen","current")]
  self.assertEqual(m.result(p,v)["candidateKeys"],[m.KEY])
  for bad in ([],[v[0],v[0]|{"physicalCredit":True}],[v[0]|{"variant":"other"}]*2,[p["modes"]["frozen"]["result"]["actualMarkers"][1]]*2):
   with self.assertRaises(ValueError):m.result(p,bad)
 def test_wrong_archive(self):
  p=m.proof()
  for f in (m.new_raw,m.retained_raw):
   with self.assertRaises(ValueError):f(b"wrong bytes",p["modes"]["frozen"])
 def test_cleanup(self):
  marker={"profilePortFile":True,"loopbackVersion":True,"ownedListener":True,"pgid":10,"sid":10,"ownerPid":11,"port":1234}
  cleanup={"groupRetired":True,"exitCode":0,"timeout":False,"primaryErrorType":None,"owner":{"pid":10,"pgid":10,"sid":10,"start":123}}
  log=lambda r:("OWNED_CHROME_READY "+json.dumps(r)+"\n").encode()
  enc=lambda r:json.dumps(r).encode()
  self.assertEqual(m.startup(log(marker),enc(cleanup)),10)
  for r,c in [(marker|{"ownedListener":False},cleanup),(marker|{"ownerPid":10},cleanup),(marker,cleanup|{"groupRetired":False}),(marker,cleanup|{"owner":{"pid":10,"pgid":10,"sid":9,"start":123}})]:
   with self.assertRaises(ValueError):m.startup(log(r),enc(c))
if __name__=="__main__":unittest.main()
