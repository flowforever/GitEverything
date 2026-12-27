"""Synthetic parser negative tests; no E2E result."""
import importlib.util,pathlib,unittest
s=importlib.util.spec_from_file_location("p",pathlib.Path(__file__).with_name("e2e-git-003-contract-policy.py"));p=importlib.util.module_from_spec(s);s.loader.exec_module(p)
def packet():
    suites={}
    for path,title in sorted(p.GIT003_CONTRACT_POLICY):
        suites.setdefault(path,[]).append({"title":title,"fullName":"suite "+title,"status":"passed"})
    return {"success":True,"numFailedTests":0,"numPendingTests":0,"numTotalTests":7,"numPassedTests":7,"testResults":[{"name":"/test/"+path,"status":"passed","assertionResults":assertions} for path,assertions in suites.items()]}
class Tests(unittest.TestCase):
    def test_scope_and_exact(self):
        p.verify_raw_assertions(packet());self.assertEqual(p.git003_contract_policy({"caseId":"GE-GIT-003","level":"contract","platform":"linux"}),p.GIT003_CONTRACT_POLICY);self.assertIsNone(p.git003_contract_policy({"caseId":"GE-GIT-003","level":"native","platform":"linux"}))
    def test_rejects_wrong_or_missing(self):
        for mutate in (lambda r:r.update(success=False),lambda r:r.update(numPendingTests=1),lambda r:r["testResults"][0]["assertionResults"].pop(),lambda r:r["testResults"][0]["assertionResults"].append(r["testResults"][0]["assertionResults"][0]),lambda r:r["testResults"][0].update(name="/wrong"),lambda r:r["testResults"][0]["assertionResults"][0].update(status="failed")):
            r=packet();mutate(r)
            with self.assertRaises(AssertionError):p.verify_raw_assertions(r)
if __name__=="__main__":unittest.main()
