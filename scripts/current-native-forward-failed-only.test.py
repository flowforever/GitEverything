import importlib.util,unittest,copy
from pathlib import Path
p=Path(__file__).with_name("e2e-current-native-retained-fetch.py");s=importlib.util.spec_from_file_location("m",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_failed_only_prior_roster(self):
  run={"id":m.PRIOR_RUN,"run_attempt":1,"status":"completed","conclusion":"failure","event":"workflow_dispatch","head_sha":m.PRIOR_SHA,"head_branch":m.PRIOR_BRANCH,"path":m.WORKFLOW,"repository":{"id":1460836179},"head_repository":{"id":1460836179}}
  jobs={};arts={}
  for name,(jid,jname,result,aid,size,digest) in m.PRIOR_ROWS.items():
   jobs[name]={"id":jid,"name":jname,"run_id":m.PRIOR_RUN,"run_attempt":1,"status":"completed","conclusion":result,"steps":[{"name":"Current Native exact retained fixture (one new row only)","status":"completed","conclusion":result},{"name":"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","status":"completed","conclusion":"success"}]}
   arts[name]={"id":aid,"name":f"current-native-forward-{name}-{m.PRIOR_RUN}-attempt-1","size_in_bytes":size,"digest":"sha256:"+digest,"expired":False,"workflow_run":{"id":m.PRIOR_RUN,"head_sha":m.PRIOR_SHA,"head_branch":m.PRIOR_BRANCH,"repository_id":1460836179,"head_repository_id":1460836179}}
  for row in ("repo-dock","app008"):m.validate_prior(run,jobs,arts,row)
  for row in ("repo-close","mr-close","mr-dock",None):
   with self.assertRaises(ValueError):m.validate_prior(run,jobs,arts,row)
  for k in jobs:
   bad=copy.deepcopy(jobs);bad[k]["conclusion"]="skipped"
   with self.assertRaises(ValueError):m.validate_prior(run,bad,arts,"repo-dock")
   bad=copy.deepcopy(arts);bad[k]["digest"]="sha256:"+"0"*64
   with self.assertRaises(ValueError):m.validate_prior(run,jobs,bad,"app008")
if __name__=="__main__":unittest.main()
