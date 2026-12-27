import copy,importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('candidate',HERE/'e2e-next-native-win-rep-audit.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
class Guards(unittest.TestCase):
 def test_clipboard_missing_duplicate_failed(self):
  good=[{'id':'GE-REP-006','name':a.MARKERS['core'][0],'result':'passed','details':{k:True for k in ('repoIdentityExact','nameExact','pathExact','syntheticClipboardSentinel','headIndexUnchanged')}}]
  a.detail('core',good)
  for rows in [[],good+good,[{**good[0],'result':'failure'}],[{**good[0],'details':{**good[0]['details'],'pathExact':False}}]]:
   with self.assertRaises(ValueError):a.detail('core',rows)
 @unittest.skipUnless(os.getenv('GE_WIN_REP_RAW_DIR'),'actual immutable raw only')
 def test_all_actual_raw_and_mutation_rejection(self):
  root=pathlib.Path(os.environ['GE_WIN_REP_RAW_DIR']);old=a.d.proof(HERE.parent);p=old['rawProducers']['windows'];pin=old['rawScenarios']['windows/core'];b=(root/'github-actions-artifact-17979707416.zip').read_bytes()
  with a.h.open_zip(b,pin['size'],pin['sha256']) as z:
   producer=a.h.parse(z.read('frozen-desktop-manifest.json'));a.detail('core',a.h.parse(z.read('native-case-evidence.json'))['checks'])
  self.assertTrue(a.d.raw('windows/core',pin,b,p,producer)['rawVerified'])
  for s,f in [('desktop-repo-menu','native-137-win-menu-pass.zip'),('desktop-repo-external','native-144-win-external-pass.zip'),('desktop-repo-file-manager','raw149/win-file-manager.zip')]:
   data=(root/f).read_bytes();self.assertTrue(a.raw(s,data,p,producer)['rawVerified'])
   with self.assertRaises(ValueError):a.raw(s,data[:-1]+bytes([data[-1]^1]),p,producer)
   pin=a.PINS[s]
   with a.h.open_zip(data,pin['size'],pin['sha256']) as z:
    j=lambda n:a.h.parse(z.read(n));r=j(pin['report']);rt=r['runtime'];root_scope=rt['path'].rsplit('\\',1)[0]
    for change in ['drop','duplicate','failed','wrong-destination']:
     rows=copy.deepcopy(r['checks'])
     if change=='drop':rows.pop()
     elif change=='duplicate':rows.append(rows[0])
     elif change=='failed':rows[0]['result']='failure'
     elif s=='desktop-repo-menu':rows[0]['details']['selectedCheckout']='foreign'
     elif s=='desktop-repo-external':rows[1]['details']['receipt']['argv']=['foreign']
     else:rows[0]['details']['after']['matches'][0]['path']='foreign'
     with self.assertRaises(ValueError):a.detail(s,rows,root_scope,rt['pid'],j)
if __name__=='__main__':unittest.main()
