import copy,importlib.util,json,os,pathlib,unittest,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('sec002',ROOT/'scripts/e2e-historical-native-sec002-linux-audit.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_one_cell_and_category_boundaries(self):
  p=m.proof(ROOT);self.assertEqual(p['eligible'],[{'caseId':'GE-SEC-002','layer':'native','platform':'linux','scenarios':list(m.PINS)}]);self.assertEqual(p['requiredCategories'],m.CATEGORIES)
  for key in ['caseAdmitted','canonicalAdmissionChanged','arbitraryRealSecretsOrAllNetworkDestinationsClaimed','realAccountClaimed','signedReleaseClaimed','physicalCredit']:self.assertIs(p[key],False)
  self.assertTrue(p['priorSampledNetworkNotCredited'])
  for c,platform in [('GE-SEC-002','windows'),('GE-SEC-002','macos'),('GE-SEC-001','linux')]:
   with self.assertRaises(ValueError):m.expected(ROOT,c,platform)
  self.assertEqual(m.expected(ROOT,'GE-SEC-002','linux')['sourceRuns'],list(m.PINS.values()))
 def test_no_known_synthetic_secret_in_log_or_artifact(self):
  m.scan(b'ordinary safe diagnostic receipt')
  for b in (b'synthetic-e2e-token',b'synthetic-hook-payload-must-not-persist',b'SYNTHETIC-PRIVATE-11111111-1111-1111-1111-111111111111',b'GE-SYNTHETIC-EXPORT-PRIVATE-11111111-1111-1111-1111-111111111111'):
   with self.assertRaises(ValueError):m.scan(b)
  with self.assertRaises(ValueError):m.network_raw(b'foreign archive',m.N_SIZE,m.N_SHA)
 def test_actual_raw_and_negative_observations_if_supplied(self):
  raw=os.environ.get('GE_SEC002_RAW_JOIN')
  if not raw:return
  read=lambda i:(pathlib.Path(raw)/f'{i}.zip').read_bytes()
  producer=m.d.producer_raw(read(m.PROD));self.assertEqual(m.replay_raw(read,producer),m.proof(ROOT)['verifiedRaw'])
  with zipfile.ZipFile(pathlib.Path(raw)/f'{m.N_ART}.zip') as z:q=json.loads(z.read('forge-gui-evidence.json'))
  m.report(q)
  for idx in range(19):
   bad=copy.deepcopy(q);bad['securityNetworkObservations'][idx]['count']+=1
   with self.assertRaises(ValueError):m.report(bad)
  for name in ('beforeProbe','afterFirstProbe','afterFirstPositive','beforeSecondProbe','afterSecondProbe','afterSecondPositive','afterClose'):
   bad=copy.deepcopy(q);bad['checks'][0]['details']['cumulativeCounters'][name]+=1
   with self.assertRaises(ValueError):m.report(bad)
  bad=copy.deepcopy(q);bad['securityNetworkObservations'][1]['count']=True
  with self.assertRaises(ValueError):m.report(bad)
  bad=copy.deepcopy(q);bad['securityNetworkSeedProof']['openClipboardMergeRequests']=False
  with self.assertRaises(ValueError):m.report(bad)
  bad=copy.deepcopy(q);bad['cliProcessTraces']=[x for x in bad['cliProcessTraces'] if x['path']!='/api/v4/projects/team%2Fproject/merge_requests/5']
  with self.assertRaises(ValueError):m.report(bad)
  bad=copy.deepcopy(q);bad['remoteWrites']=True
  with self.assertRaises(ValueError):m.report(bad)
if __name__=='__main__':unittest.main()
