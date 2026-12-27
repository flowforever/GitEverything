import copy,importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('candidate',HERE/'e2e-next-native-linux-rep-audit.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
class Guards(unittest.TestCase):
 def test_exact_dispatch_and_no_false_claim(self):
  root='/home/runner/work/_temp/ge-native-e2e.abc';repo=root+'/home/FixtureCheckout';editor={'argv':[repo],'cwd':'/home/runner/work/GitEverything/GitEverything'};terminal={'argv':['--fixture-target',repo],'cwd':repo};receipt={'editor':editor,'terminal':terminal}
  rows=[{'id':'GE-REP-006','name':a.MARKERS['repo-external-actions'][0],'result':'passed','details':{**receipt,'syntheticExternalHandlers':True,'noRealIdeOrTerminalClaim':True}},{'id':'GE-REP-006','name':a.MARKERS['repo-external-actions'][1],'result':'passed','details':{'explorer':editor,'syntheticExternalHandler':True}}]
  a.detail('repo-external-actions',rows,root,receipt)
  for mutate in [lambda x:x.pop(),lambda x:x.append(x[0]),lambda x:x[0].update(result='failure'),lambda x:x[1]['details'].update(explorer={'argv':['foreign'],'cwd':repo}),lambda x:x[0]['details'].update(noRealIdeOrTerminalClaim=False)]:
   x=copy.deepcopy(rows);mutate(x)
   with self.assertRaises(ValueError):a.detail('repo-external-actions',x,root,receipt)
 @unittest.skipUnless(os.getenv('GE_NEXT_NATIVE_RAW_DIR'),'actual independently downloaded immutable raw archives only')
 def test_actual_raw_exact_all_four_and_tampered_rejection(self):
  base=pathlib.Path(os.environ['GE_NEXT_NATIVE_RAW_DIR']);_,aid,size,sha,_=a.h.PIN['core'];core=(base/f'github-actions-artifact-{aid}.zip').read_bytes()
  with a.h.open_zip(core,size,sha) as z:
   p=a.h.parse(z.read('frozen-build-frozen-provenance.json'))['historicalBuild'];producer={'job':p['job'],'artifact':p['artifact'],'manifest':a.h.parse(z.read('frozen-build-manifest.json'))}
   a.detail('core',a.h.parse(z.read('native-case-evidence.json'))['checks'],a.h.parse(z.read('network-isolation.json'))['fixtureRoot'])
  self.assertTrue(a.h.verify_raw('core',core,producer)['rawVerified'])
  for s,(_,_,_,aid,_,_,_,_,_) in a.PINS.items():
   b=(base/f'github-actions-artifact-{aid}.zip').read_bytes();self.assertTrue(a.raw(s,b,producer)['rawVerified'])
   with self.assertRaises(ValueError):a.raw(s,b[:-1]+bytes([b[-1]^1]),producer)
if __name__=='__main__':unittest.main()
