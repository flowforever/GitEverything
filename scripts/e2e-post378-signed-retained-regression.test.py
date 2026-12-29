import copy,importlib.util,pathlib,os,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('reg',ROOT/'scripts/e2e-post378-signed-retained-regression.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_no_fresh_execution_receipts(self):
  self.assertEqual(sum(r['checks'] for r in m.EXPECTED if r['slot'].startswith('native-')),57)
  self.assertEqual(sum(r['checks'] for r in m.EXPECTED if not r['slot'].startswith('native-')),11)
  for r in m.EXPECTED:self.assertFalse(r['caseAdmitted']);self.assertFalse(r.get('freshExecution',r.get('freshConsumer')))
 def test_wrong_raw_refused(self):
  for kind in m.CR:
   with self.assertRaises(ValueError):m.cr_raw(b'bad',kind)
  with self.assertRaises(ValueError):m.retention_log(b'bad')
 def test_actual_raw_if_locally_available(self):
  path=os.environ.get('GE_POST378_LOCAL_RAW')
  if not path:return
  p=pathlib.Path(path)
  for kind,(_,aid,*_) in m.CR.items():self.assertEqual(m.cr_raw((p/f'github-actions-artifact-{aid}.zip').read_bytes(),kind)['artifact'],aid)
  log=pathlib.Path(os.environ['GE_POST378_LOCAL_RET_LOG']).read_bytes();self.assertEqual(m.retention_log(log),m.EXPECTED)
  with self.assertRaises(ValueError):m.retention_log(log+b'injected')
if __name__=='__main__':unittest.main()
