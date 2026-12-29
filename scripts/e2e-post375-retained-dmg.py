"""Retain actual previous #373 retained DMG chain on exact SEC002 evidence-only PR."""
import hashlib,importlib.util,json,os,pathlib,re
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO='flowforever/GitEverything';BASE='ab2bbccabc7d3571b821c328023915192dbc4fe6';BRANCH='test/e2e-historical-sec002-linux-closure'
WF='.github/workflows/preview-updater-check.yml'
PINS={'scripts/e2e-post372-retained-dmg.py':'819f05d43bfd703adaee737e5c8a0f2eb2769a4755ba0013889b2798ee9b5737','scripts/e2e-post371-fixture-predecessor.py':'767f5e950fd2b4d9cc5329fc1138338b0a4f22732ff086850b85c0c986fc2bd3','scripts/e2e-historical-proof-primitives.py':'8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a'}
def req(ok,msg):
 if not ok:raise ValueError(msg)
def module(name,path):
 spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def receipt_match(actual,expected):
 req(actual==expected and actual["caseAdmitted"] is False and actual["freshDmgFixtureRun"] is False and actual["nativeCredit"] is False and actual["releaseVerified"] is False and actual["authenticatedPredecessor"]["run"]==52452090962 and actual["authenticatedPredecessor"]["job"]==162260664922 and actual["retained372"]=={"run":52460238932,"job":162287114152,"artifact":18118193741,"sha256":"9981b6ca08ad660c149e4a01722d5fda87300256df35b9695c8287c2c3044859","directOriginalRevalidated":True},"wrong #373 retained receipt or original #371/#372 chain")
def verify_373(prior,api,authenticated,retained372):
 h=module("scope_audit",ROOT/"scripts/e2e-historical-scope-audit.py")
 oldbase="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc";head="e6ec94edd4ca1b4d10bae0b094fe2eb63790d6a2";source="6876cb8f489ad6b3475c8e52651edffa214844e1";tree="74b7ce730bd0cf1f8a82be52a754d3505843b613";merged="451178ee5276f644dbaa52ae249d1614aafba603"
 run=52472187027;job=162326269323;aid=18124565724;digest="281328fefef2bb3d32ca29c3e729d3332bc193f67b2fa80085abbf05dcbd9ec2";name="e2e-post372-dmg-retained-52472187027-attempt-1";branch="test/e2e-historical-nat008-sec001-closure"
 get=api.metadata_get
 old=json.loads(prior.exact_pr_get("pulls/373"));prior.pr_identity(old,373,oldbase,head,branch)
 req(old["state"]=="closed" and old["merged"] is True and old["merge_commit_sha"]==merged,"wrong reviewed #373 merge")
 for ref,parents in ((merged,[oldbase]),(head,["1fed927a2f511b66f1e2c96f7a16238567196aea"]),(source,[oldbase,head])):
  c=json.loads(get("git/commits/"+ref));req(c["sha"]==ref and c["tree"]["sha"]==tree and [p["sha"] for p in c["parents"]]==parents,"wrong #373 exact source tree")
 r=json.loads(get("actions/runs/"+str(run)))
 req(r["id"]==run and r["run_attempt"]==1 and r["head_sha"]==head and r["head_branch"]==branch and r["event"]=="pull_request" and r["path"].split("@")[0]==WF and r["repository"]["id"]==r["head_repository"]["id"]==1460836179 and r["conclusion"]=="success" and r["status"]=="completed","wrong exact #373 preview run")
 jobs=h.jobs_of(get,run);j=h.exact_job(jobs,job,"dmg_scope",run,head)
 steps=[x for x in j["steps"] if x["number"]==14];req(len(steps)==1 and steps[0]["name"]=="Authenticate exact retained #372 predecessor (dmg)" and steps[0]["status"]=="completed" and steps[0]["conclusion"]=="success","actual #373 retained gate was not successful")
 skips=[x for x in jobs if x["name"]=="signed-macos-dmg-fixture"]
 req(len(skips)==1 and skips[0]["id"]==162326536673 and skips[0]["run_id"]==run and skips[0]["run_attempt"]==1 and skips[0]["head_sha"]==head and skips[0]["status"]=="completed" and skips[0]["conclusion"]=="skipped" and not skips[0].get("steps"),"unexpected #373 fresh native fixture")
 arts=h.arts_of(get,run);h.exact_artifact(get,arts,run,head,aid,name,1140,digest)
 raw=api.read_upload_job_log(f"actions/jobs/{job}/logs")
 h.old.verify_upload_job(raw,name,{"artifactId":aid,"sha256":digest})
 with h.open_zip(get(f"actions/artifacts/{aid}/zip"),1140,digest) as z:
  req(z.namelist()==["ge-post372-dmg-retained.json"],"wrong #373 retained receipt archive")
  actual=json.loads(z.read("ge-post372-dmg-retained.json"))
  expected={**authenticated,"retained372":retained372,"currentSource":source,"currentTree":tree,"currentBase":oldbase,"currentHead":head,"currentPr":373,"currentRun":str(run),"currentAttempt":"1","currentJob":"dmg_scope","currentWorkflowRef":REPO+"/"+WF+"@refs/pull/373/merge","caseAdmitted":False,"nativeCredit":False,"freshDmgFixtureRun":False,"releaseVerified":False}
  receipt_match(actual,expected)
 return {"run":run,"job":job,"artifact":aid,"sha256":digest,"directOriginalRevalidated":True}
def main():
 for n,digest in PINS.items():
  p=ROOT/n;req(p.is_file() and not p.is_symlink() and hashlib.sha256(p.read_bytes()).hexdigest()==digest,'prior exact verifier changed')
 e=os.environ;scope=module('scope',ROOT/'scripts/e2e-post375-evidence-scope.py')
 req(scope.BASE==BASE and scope.BRANCH==BRANCH and scope.classify(ROOT,e),'wrong exact combined evidence source')
 head=scope.git(ROOT,'rev-parse','HEAD').decode().strip();tree=scope.git(ROOT,'rev-parse','HEAD^{tree}').decode().strip()
 req(e.get('GITHUB_EVENT_NAME')=='pull_request' and e.get('RUNNER_ENVIRONMENT')=='github-hosted' and e.get('RUNNER_OS') == 'Linux' and e.get('GITHUB_JOB')=='dmg_scope' and e.get('GITHUB_SHA')==head==e.get('GITHUB_WORKFLOW_SHA'),'wrong hosted retained DMG route')
 event=json.loads(pathlib.Path(e['GITHUB_EVENT_PATH']).read_bytes());n=event['number'];pr=event['pull_request'];candidate=pr['head']['sha'];ref=f'refs/pull/{n}/merge'
 req(type(n)is int and n>375 and re.fullmatch('[a-f0-9]{40}',candidate) and e.get('GITHUB_REF')==ref and e.get('GITHUB_WORKFLOW_REF')==REPO+'/'+WF+'@'+ref,'wrong exact current PR route')
 prior=module('predecessor',ROOT/'scripts/e2e-post371-fixture-predecessor.py');api=module('historical',ROOT/'scripts/e2e-historical-proof-primitives.py')
 prior.pr_identity(pr,n,BASE,candidate,BRANCH);live=json.loads(prior.exact_pr_get(f'pulls/{n}'));prior.pr_identity(live,n,BASE,candidate,BRANCH)
 req(live['state']=='open' and live['merged'] is False and live['merge_commit_sha']==head and scope.git(ROOT,'show','-s','--format=%P',head).decode().split()==[BASE,candidate] and scope.git(ROOT,'rev-parse',candidate+'^{tree}').decode().strip()==tree,'wrong exact current merge')
 prior.fixture_equivalence(ROOT,scope,head)
 authenticated=prior.verify_remote(prior.exact_pr_get,api.metadata_get,api.listed,api.validate_job,api.read_upload_job_log,prior.parser(ROOT))
 previous=module('previous',ROOT/'scripts/e2e-post372-retained-dmg.py')
 retained372=previous.verify_372(prior,api,authenticated)
 retained=verify_373(prior,api,authenticated,retained372)
 run=e.get('GITHUB_RUN_ID','');attempt=e.get('GITHUB_RUN_ATTEMPT','');req(re.fullmatch('[1-9][0-9]*',run) and int(run)>prior.RUN and re.fullmatch('[1-9][0-9]*',attempt),'wrong current run/attempt')
 receipt={**authenticated,"retained373":retained,'currentSource':head,'currentTree':tree,'currentBase':BASE,'currentHead':candidate,'currentPr':n,'currentRun':run,'currentAttempt':attempt,'currentJob':'dmg_scope','currentWorkflowRef':e['GITHUB_WORKFLOW_REF'],'caseAdmitted':False,'nativeCredit':False,'freshDmgFixtureRun':False,'releaseVerified':False}
 with (pathlib.Path(e['RUNNER_TEMP'])/'ge-post375-dmg-retained.json').open('x') as out:json.dump(receipt,out,sort_keys=True,indent=2)
 with pathlib.Path(e['GITHUB_OUTPUT']).open('a') as out:out.write('exact_retained=true\n')
if __name__=='__main__':main()
