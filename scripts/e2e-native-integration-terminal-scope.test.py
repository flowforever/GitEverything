"""Offline precise route negatives, no app or provider."""
import importlib.util,json,os,pathlib,tempfile,unittest
spec=importlib.util.spec_from_file_location("scope",pathlib.Path(__file__).with_name("e2e-native-integration-terminal-scope.py"));s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
class Tests(unittest.TestCase):
 def test_exact_route_and_foreign_phase(self):
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d)/"event.json";event={"ref":s.REF,"repository":{"id":s.RID,"owner":{"id":s.OWNER},"full_name":s.REPO},"inputs":{"profile":"daily"}};p.write_text(json.dumps(event))
   env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":s.REPO,"GITHUB_REPOSITORY_ID":str(s.RID),"GITHUB_REPOSITORY_OWNER_ID":str(s.OWNER),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":s.REF,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":s.REPO+"/"+s.WF+"@"+s.REF,"GITHUB_EVENT_PATH":str(p)}
   s.exact_context(env,"scope");row={**env,"GE_NATIVE_CASE_ROW":"int003-terminal","GE_NATIVE_SCENARIO":"int003-terminal"};s.exact_context(row,"row")
   for v in ("int003-research","int003-automation"):s.exact_context({**env,"GE_NATIVE_CASE_ROW":v,"GE_NATIVE_SCENARIO":v},"row")
   for q,phase in [(row,"scope"),(env,"row"),({**row,"GE_NATIVE_SCENARIO":"tools-task"},"row"),({**row,"GE_NATIVE_SECURITY_PHASE":"network"},"row"),({**env,"GITHUB_RUN_ATTEMPT":"2"},"scope"),({**env,"GITHUB_EVENT_NAME":"push"},"scope")]:
    with self.assertRaises(ValueError):s.exact_context(q,phase)
   event["inputs"]["profile"]="weekly";p.write_text(json.dumps(event))
   with self.assertRaises(ValueError):s.exact_context(env,"scope")
 @unittest.skipUnless(os.getenv("GE_INT003_PRIOR_RAW"),"optional actual prior Tools raw")
 def test_actual_prior_raw_and_mutation(self):
  raw=pathlib.Path(os.environ["GE_INT003_PRIOR_RAW"]).read_bytes();self.assertEqual(s.prior_raw(raw)["priorToolsChecks"],2)
  with self.assertRaises(ValueError):s.prior_raw(raw[:-1])
if __name__=="__main__":unittest.main()
