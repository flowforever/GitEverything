import importlib.util,json,unittest
from pathlib import Path
P=Path(__file__).with_name("e2e-current-native-normal-forward-proof.py")
S=importlib.util.spec_from_file_location("proof",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
class ProofTests(unittest.TestCase):
 def artifact(self,p):
  return {"id":p["id"],"name":p["name"],"size_in_bytes":p["size"],"digest":"sha256:"+p["sha256"],"expired":False,"workflow_run":{"id":p["run"],"repository_id":M.RID,"head_repository_id":M.RID,"head_sha":p["head"],"head_branch":p["branch"]}}
 def test_exact_artifact_lists(self):
  for run in (M.RUN,M.PRIOR):
   rows=[self.artifact(p) for p in M.ARTS.values() if p["run"]==run];M.verify_list({"total_count":len(rows),"artifacts":rows},run)
   with self.assertRaises(ValueError):M.verify_list({"total_count":len(rows)+1,"artifacts":rows},run)
 def test_artifact_negative(self):
  row=self.artifact(M.NORMAL)
  for k,v in (("expired",True),("name","quarantine"),("size_in_bytes",1),("digest","sha256:"+"0"*64)):
   with self.assertRaises(ValueError):M.verify_art({**row,k:v},M.NORMAL)
 def test_run_exact_and_negative(self):
  r={"id":M.RUN,"head_sha":M.HEAD,"head_branch":M.BRANCH,"event":"pull_request","status":"completed","conclusion":"failure","run_attempt":1,"path":M.WORKFLOW,"repository":{"id":M.RID,"full_name":M.REPO},"head_repository":{"id":M.RID}}
  M.verify_run(r,M.RUN,M.HEAD,M.BRANCH,"pull_request")
  for k,v in (("run_attempt",2),("conclusion","success"),("head_sha","0"*40),("event","workflow_dispatch")):
   with self.assertRaises(ValueError):M.verify_run({**r,k:v},M.RUN,M.HEAD,M.BRANCH,"pull_request")
 def test_steps_exact_and_no_quarantine(self):
  rows=[{"number":int(n),"name":v[0],"status":"completed","conclusion":v[1]} for n,v in M.STEPS.items()]
  M.steps({"steps":rows},M.STEPS)
  for row in rows:
   if row["number"]==19:row["conclusion"]="success"
  with self.assertRaises(ValueError):M.steps({"steps":rows},M.STEPS)
 def test_binding_order_and_exact_json(self):
  lines=["2026-12-29T22:57:28.5457735Z manifest_sha256="+M.BIND["manifestSha256"],"2026-12-29T22:57:33.1551011Z SHA256 digest of uploaded artifact is "+M.BIND["artifactDigest"],"2026-12-29T22:57:33.6457301Z Artifact "+M.BIND["artifactName"]+" successfully finalized. Artifact ID 18191057934","2026-12-29T22:57:33.6458326Z Artifact "+M.BIND["artifactName"]+" has been successfully uploaded! Final size is 31398730 bytes. Artifact ID is 18191057934","2026-12-29T22:57:34.6271801Z "+json.dumps(M.BIND)]
  M.binding(lines)
  with self.assertRaises(ValueError):M.binding(list(reversed(lines)))
  with self.assertRaises(ValueError):M.binding(lines+[lines[0]])
  with self.assertRaises(ValueError):M.binding(lines[:-1]+["2026-12-29T22:57:34.6271801Z {}"])
 def test_log_canonical(self):
  self.assertEqual(M.canonical_log(b"a\r\nb\r\n",4,M.sha(b"a\nb\n")),["a","b"])
  with self.assertRaises(ValueError):M.canonical_log(b"opaque",M.LOG_BYTES,M.LOG_SHA)
 def test_prior_raw_wrong_digest(self):
  for row,key in (("repo-dock","repo"),("app008","app")):
   pin=M.ARTS[str(M.FAILURES[key]["artifact"])]
   with self.assertRaises(ValueError):M.exact_old_zip(b"not archive",pin,row)
if __name__=="__main__":unittest.main()
