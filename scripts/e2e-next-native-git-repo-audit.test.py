import copy,importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('candidate',HERE/'e2e-next-native-git-repo-audit.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
class Guards(unittest.TestCase):
 def test_fixed_candidates_only(self):
  self.assertEqual(set(a.CELLS),{('GE-GIT-002','windows'),('GE-GIT-002','macos'),('GE-REP-002','windows')})
  self.assertNotIn(('GE-APP-001','windows'),a.CELLS);self.assertNotIn(('GE-REP-006','macos'),a.CELLS)
 def test_complete_positive_exact_refs_and_flags(self):
  names=[x[1] for x in a.POSITIVE];rows=[dict(id='GE-GIT-002',name=n,result='passed',details={k:True for k in a.POSITIVE[i][2]}) for i,n in enumerate(names)]
  rows[0]['details'].update(oldHead='a'*40,remoteHead='b'*40);rows[1]['details']['remoteHead']='b'*40;rows[2]['details'].update(remoteFrom='b'*40,remoteTo='c'*40);rows[3]['details'].update(localHead='c'*40,remoteHead='d'*40)
  a.positive(rows)
  for mutation in (lambda r:r.pop(),lambda r:r.append(r[0]),lambda r:r[0].update(result='failure'),lambda r:r[1]['details'].update(remoteHead='e'*40),lambda r:r[3]['details'].update(dirtyFilePreserved=False)):
   x=copy.deepcopy(rows);mutation(x)
   with self.assertRaises(ValueError):a.positive(x)
 @unittest.skipUnless(os.getenv('GE_NEXT_NATIVE_RAW_DIR'),'actual independently downloaded immutable raw archives only')
 def test_actual_raw_exact_pinned_reports_and_tamper(self):
  root=HERE.parent;path=pathlib.Path(os.environ['GE_NEXT_NATIVE_RAW_DIR']);old=a.d.proof(root)
  for platform in ('windows','macos'):
   name=platform+'/core';pin=old['rawScenarios'][name];p=old['rawProducers'][platform];raw=(path/f"github-actions-artifact-{pin['artifact']}.zip").read_bytes()
   with a.h.open_zip(raw,pin['size'],pin['sha256']) as z:m=a.h.parse(z.read('frozen-desktop-manifest.json'));a.positive(a.h.parse(z.read('native-case-evidence.json' if platform=='windows' else 'native-seeded-case-evidence.json'))['checks'])
   self.assertTrue(a.d.raw(name,pin,raw,p,m)['rawVerified'])
  for name,pin in a.PINS.items():
   p=old['rawProducers'][name.split('/')[0]];raw=(path/f"github-actions-artifact-{pin['artifact']}.zip").read_bytes()
   with a.h.open_zip(raw,pin['size'],pin['sha256']) as z:m=a.h.parse(z.read('frozen-desktop-manifest.json'))
   self.assertTrue(a.supplemental_raw(name,raw,p,m)['rawVerified'])
   with self.assertRaises(ValueError):a.supplemental_raw(name,raw[:-1]+bytes([raw[-1]^1]),p,m)
   with self.assertRaises(ValueError):a.supplemental_raw(name,raw,{**p,'binarySha256':'f'*64},m)
if __name__=='__main__':unittest.main()
