"""Small synthetic negative fixtures for fixed proof/actual raw parser."""
import copy,hashlib,importlib.util,io,json,pathlib,unittest,zipfile
p=pathlib.Path(__file__).with_name('e2e-historical-contract-closure-audit.py')
s=importlib.util.spec_from_file_location('closure',p);a=importlib.util.module_from_spec(s);s.loader.exec_module(a)

class Test(unittest.TestCase):
 def fixture(self,mutate=lambda d,v:None):
  p=copy.deepcopy(a.fixed());mode='frozen';expected=p['vitestExpected'];r={'source':p['baselineSha'],'candidate':p['sourceSha'],'candidateTree':p['sourceTree'],'mode':mode,'reviewedTestTree':p['reviewedTestTree'],'manifestSha256':p['manifestSha256'],'testFiles':p['testFiles'],'actualVitest':[[x['path'],x['fullName']] for x in expected],'shellPolicyPassed':2,'updaterPolicyPassed':1,'methodPassed':3,**dict.fromkeys(('priorResultsRerun','caseAdmitted','appBuild','nativeCredit'),False)}
  v={'success':True,'numPassedTests':6,'numFailedTests':0,'testResults':[{'name':'/fixture/'+x['path'],'assertionResults':[{'status':'passed','fullName':x['fullName']}]} for x in expected]}
  mutate(r,v)
  files={'dependencies.log':'fixture','vitest.log':'fixture','result.json':json.dumps(r),'vitest-new-contract.json':json.dumps(v),'shell-policy.log':'test_a ... ok\ntest_b ... ok\nRan 2 tests\nOK\n','updater-policy.log':'test_a ... ok\nRan 1 test\nOK\n','performance-method.log':'# tests 3\n# pass 3\n# fail 0\n# skipped 0\n'}
  buf=io.BytesIO()
  with zipfile.ZipFile(buf,'w') as z:
   for name,data in files.items():z.writestr(name,data)
  raw=buf.getvalue();p['artifacts'][mode][2:]=[len(raw),hashlib.sha256(raw).hexdigest()]
  return raw,p,mode
 def test_fixed_six_no_credit_in_other_layers(self):
  p=a.fixed();self.assertEqual(a.result(p)['candidateKeys'],a.KEYS);self.assertFalse(a.result(p)['caseAdmitted']);self.assertFalse(a.result(p)['performanceCredit']);self.assertFalse(a.result(p)['rendererCredit'])
 def test_exact_fixture(self):a.closed_new(*self.fixture())
 def test_wrong_source_or_credit_or_manifest_rejected(self):
  for patch in ({'source':'0'*40},{'candidateTree':'0'*40},{'manifestSha256':'0'*64},{'caseAdmitted':True},{'nativeCredit':True},{'priorResultsRerun':True}):
   with self.assertRaises(ValueError):a.closed_new(*self.fixture(lambda d,v:d.update(patch)))
 def test_missing_duplicate_or_failed_actual_name_refused(self):
  for mutate in (lambda d,v:v['testResults'].pop(),lambda d,v:v['testResults'].append(v['testResults'][0]),lambda d,v:v['testResults'][0]['assertionResults'][0].update(status='pending')):
   with self.assertRaises(ValueError):a.closed_new(*self.fixture(mutate))
 def test_raw_archive_identity(self):
  raw,p,mode=self.fixture()
  with self.assertRaises(ValueError):a.closed_new(raw+b'x',p,mode)
if __name__=='__main__':unittest.main()
