"""Offline exact INT003 manifest/source/actual retained replay negatives."""
import copy,importlib.util,os,pathlib,unittest,zipfile
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('audit',HERE/'e2e-historical-native-int003-linux-audit.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def test_exact_manifest_one_cell(self):
  p=m.proof(HERE.parent)
  self.assertEqual(list(p['rawScenarios']),list(m.PINS));self.assertEqual(len(p['eligible']),1)
  r=m.expected(HERE.parent,'GE-INT-003','linux');self.assertEqual(r['sourceRuns'],list(m.PINS.values()))
  for case,platform in [('GE-INT-003','windows'),('GE-INT-003','macos'),('GE-SEC-001','linux')]:
   with self.assertRaises(ValueError):m.expected(HERE.parent,case,platform)
  self.assertIs(p['realWebOrProviderClaimed'],False);self.assertIs(p['reportFileExportClaimed'],False);self.assertIs(p['caseAdmitted'],False)
 def test_typed_exact_and_scope(self):
  self.assertFalse(m.typed_equal({'pid':123},{'pid':'123'}));self.assertFalse(m.typed_equal({'exit':0},{'exit':False}))
  self.assertIs(m.detail('terminal')['syntheticTerminalNotRealTerminal'],True)
  self.assertIs(m.detail('research')['noActualWebProvider'],True)
  self.assertIs(m.detail('automation')['noRemoteProviderWrite'],True)
  with self.assertRaises(ValueError):m.detail('other')
 @unittest.skipUnless(os.getenv('GE_INT003_ADMISSION_RAW'),'optional actual historical raw and log replay')
 def test_actual_raw_owner_git_and_log_negatives(self):
  root=pathlib.Path(os.environ['GE_INT003_ADMISSION_RAW']);logroot=pathlib.Path(os.environ['GE_INT003_ADMISSION_LOGS'])
  prod=m.d.producer_raw((root/f'{m.f.ARTIFACT}.zip').read_bytes());m.verify_sources(HERE.parent)
  self.assertEqual(m.replay_raw(lambda aid:(root/f'{aid}.zip').read_bytes(),prod),m.checked_defaults())
  for key,p in m.PINS.items():
   b=(root/f'{p["artifactId"]}.zip').read_bytes();log=(logroot/f'job-{p["jobId"]}.log').read_bytes()
   self.assertEqual(m.log_replay(key,log),m.log_defaults()[key])
   with self.assertRaises(ValueError):m.raw(key,b[:-1],prod)
   with self.assertRaises(ValueError):m.raw(next(k for k in m.PINS if k!=key),b,prod)
   with self.assertRaises(ValueError):m.log_replay(key,log.replace(p['sha256'].encode(),b'0'*64))
   scenario=key.split('/')[1]
   if scenario=='tools-task':continue
   with zipfile.ZipFile(root/f'{p["artifactId"]}.zip') as z:
    q=m.h.parse(z.read('native-case-evidence.json'));n=m.h.parse(z.read('network-isolation.json'));pr=m.h.parse(z.read('shadow-process-summary.json'))
    mode=scenario.removeprefix('int003-');pid=pr['launches'][0]['pid'];start=pr['launches'][0]['start']
    j=lambda n:m.h.parse(z.read(n))
    m.exact_new(q,j,n['fixtureRoot'],pid,start,mode)
    with self.assertRaises(ValueError):m.exact_new(q,j,n['fixtureRoot'],pid+1,start,mode)
    bad=copy.deepcopy(q);bad['int003GapSetup']['exactFinalGit']=False
    with self.assertRaises(ValueError):m.exact_new(bad,j,n['fixtureRoot'],pid,start,mode)
    if mode=='research':
     result=m.h.parse(z.read('native-int003-research-actual-result.json'));result['reportPath']='foreign.md'
     with self.assertRaises(ValueError):m.exact_new(q,lambda n:result if n.endswith('actual-result.json') else j(n),n['fixtureRoot'],pid,start,mode)
    if mode=='automation':
     result=m.h.parse(z.read('native-int003-automation-actual-result.json'));result['after']['comments'].append(result['after']['comments'][0])
     with self.assertRaises(ValueError):m.exact_new(q,lambda n:result if n.endswith('actual-result.json') else j(n),n['fixtureRoot'],pid,start,mode)
if __name__=='__main__':unittest.main()
