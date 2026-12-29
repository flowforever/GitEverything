"""One-time same-repository Actions dispatch for independently reviewed exact sources.
No site login, personal access token, release, branch edit or build in this coordinator.
Requests exactly one separately reviewed Mac-only signed exact missing native continuation; no app/Worker/package build.
"""
import concurrent.futures, json, os, pathlib, subprocess, sys, urllib.error, urllib.parse, urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER_ID=1191872
PARENT="e8bbc5c983421d96f52da8076fc903ea77e4402c"
REF="refs/heads/test/e2e-signed-macos-beta-cancel-recovery-dispatch-20261229"
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
FILES={WORKFLOW,"scripts/e2e-one-pass-dispatch.py","scripts/e2e-one-pass-dispatch.test.py"}
TARGETS=(
 ("test/e2e-signed-macos-beta-cancel-recovery","74808fa009c32e5ecac8e388aea5297ccade3694","425fb253ca947056cd72d7bd202492274548efc5"),
)
PRIOR_TARGET="d48e02ff8e13e823db1aaa42ace522635b052aad"
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/e2e-regression.yml/dispatches"
LIST="/actions/workflows/e2e-regression.yml/runs"
def need(v,msg):
 if not v:raise ValueError(msg)
def git(*args):
 return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=20).decode().strip()
def verify_event(env,data,head,parents,paths,clean):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(REPO_ID),"wrong repository")
 need(env.get("GITHUB_EVENT_NAME")=="push" and env.get("GITHUB_REF")==REF and env.get("GITHUB_REF_TYPE")=="branch" and env.get("GITHUB_RUN_ATTEMPT")=="1","wrong one-time event")
 need(env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and env.get("GITHUB_WORKFLOW_SHA")==head==env.get("GITHUB_SHA"),"wrong checkout or workflow")
 need(data["repository"]["id"]==REPO_ID and data["repository"]["full_name"]==REPO and data["repository"]["owner"]["id"]==OWNER_ID,"wrong event repo owner")
 need(data["ref"]==REF and data["before"]==PARENT and data["after"]==head and not data.get("forced",False) and not data.get("deleted",False),"wrong one-time parent event")
 need(data.get("sender",{}).get("id")==OWNER_ID and env.get("GITHUB_ACTOR_ID")==str(OWNER_ID),"wrong authorized repo owner")
 need(parents==[PARENT] and set(paths)==FILES and len(paths)==len(FILES) and clean,"wrong exact source delta")
def verify_scope():
 env=os.environ; data=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text())
 head=git("rev-parse","HEAD")
 paths=git("diff","--name-only","--no-renames",PARENT,head).splitlines()
 verify_event(env,data,head,git("show","-s","--format=%P",head).split(),paths,not git("status","--porcelain","--untracked-files=all"))
 git("diff","--check",PARENT,head)
 print(json.dumps({"exactScope":True,"candidateHeads":len(TARGETS),"appBuildInCoordinator":False,"affectedNativeOnly":True,"windows":False,"release":False}),flush=True)
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*_args,**_kwargs):return None
def api(path,body=None):
 # Same reviewed GitHub API origin only; no redirects, token or response body logged.
 need(path.startswith("/") and not path.startswith("//") and "\n" not in path and "\r" not in path,"wrong API route")
 token=os.environ.get("GH_TOKEN","");need(token,"missing job-local Actions token")
 request=urllib.request.Request(API+path,data=None if body is None else json.dumps(body).encode(),headers={"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json","User-Agent":"GitEverything-one-pass-ci"},method="GET" if body is None else "POST")
 try:
  with urllib.request.build_opener(NoRedirect).open(request,timeout=35) as r:
   raw=r.read(4*1024*1024+1);need(len(raw)<=4*1024*1024,"GitHub API response too large")
   return r.status,json.loads(raw) if raw else None
 except urllib.error.HTTPError as e:return e.code,None
def head_pin(target,request):
 branch,sha,tree=target
 need(target==TARGETS[0],"wrong exact grouped native target")
 status,obj=request("/git/ref/heads/"+urllib.parse.quote(branch,safe="/"))
 need(status==200 and obj["ref"]=="refs/heads/"+branch and obj["object"]["type"]=="commit" and obj["object"]["sha"]==sha,"candidate branch moved: "+branch)
 status,obj=request("/git/commits/"+sha)
 need(status==200 and obj.get("sha")==sha and obj.get("tree",{}).get("sha")==tree and [p.get("sha") for p in obj.get("parents",[])]==[PRIOR_TARGET],"grouped native tree or ancestry differs")
PRIOR_RUN=52573329035
PRIOR_BRANCH="test/e2e-signed-macos-locator-continuation"
PRIOR_JOBS={
162670889156:("NON-ADMISSION exact Mac missing native continuation scope","success"),
162671053670:("NON-ADMISSION released Mac missing native continuation (core-worktree-repo)","failure"),
162671053678:("NON-ADMISSION released Mac missing native continuation (core-git-local-sync)","failure")}
PRIOR_ARTIFACTS={
18164614786:("nonadmission-signed-package-ui-52573329035-attempt-1-macos-continuation-core-worktree-repo",190587,"sha256:21baf2c645146204442fa05b7e01c1e2f279593b750e6574074bcd26288dd4fa"),
18166632914:("nonadmission-signed-package-ui-52573329035-attempt-1-macos-continuation-core-git-local-sync",159291,"sha256:5746175bc9ca57d2d686a4f082fb869cd27c13fa30bef05043a047bbd1623da2")}
def prior_failure(request):
 status,obj=request("/git/ref/heads/master")
 need(status==200 and obj["ref"]=="refs/heads/master" and obj["object"]["type"]=="commit" and obj["object"]["sha"]==PARENT,"canonical master moved")
 status,obj=request("/actions/runs/"+str(PRIOR_RUN))
 need(status==200 and obj["id"]==PRIOR_RUN and obj["head_sha"]==PRIOR_TARGET and obj["head_branch"]==PRIOR_BRANCH and obj["repository"]["id"]==REPO_ID and obj["head_repository"]["id"]==REPO_ID and obj["event"]=="workflow_dispatch" and obj["run_attempt"]==1 and obj["status"]=="completed" and obj["conclusion"]=="failure","prior exact failure unavailable")
 status,obj=request("/actions/runs/"+str(PRIOR_RUN)+"/attempts/1/jobs?per_page=10")
 rows=obj["jobs"]
 need(status==200 and obj["total_count"]==len(rows)==len(PRIOR_JOBS) and {r["id"] for r in rows}==set(PRIOR_JOBS),"prior job roster differs")
 for r in rows:
  need(r["run_id"]==PRIOR_RUN and r["status"]=="completed" and (r["name"],r["conclusion"])==PRIOR_JOBS[r["id"]],"prior exact job not terminal as expected")
 status,obj=request("/actions/runs/"+str(PRIOR_RUN)+"/artifacts?per_page=10")
 rows=obj["artifacts"]
 need(status==200 and obj["total_count"]==len(rows)==len(PRIOR_ARTIFACTS) and {r["id"] for r in rows}==set(PRIOR_ARTIFACTS),"prior artifact roster differs")
 for r in rows:
  need(r["expired"] is False and (r["name"],r["size_in_bytes"],r["digest"])==PRIOR_ARTIFACTS[r["id"]] and r["workflow_run"]=={"id":PRIOR_RUN,"repository_id":REPO_ID,"head_repository_id":REPO_ID,"head_branch":PRIOR_BRANCH,"head_sha":PRIOR_TARGET},"prior exact raw identity differs")
def preflight(request):
 need(len(TARGETS)==1 and TARGETS[0]==("test/e2e-signed-macos-beta-cancel-recovery","74808fa009c32e5ecac8e388aea5297ccade3694","425fb253ca947056cd72d7bd202492274548efc5"),"wrong fixed grouped native target")
 prior_failure(request);head_pin(TARGETS[0],request);no_existing_dispatch(TARGETS[0],request)
def no_existing_dispatch(target,request):
 branch,sha,_=target
 status,obj=request(LIST+"?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":sha,"per_page":2}))
 need(status==200 and obj["total_count"]==0 and not obj["workflow_runs"],"existing dispatch or unavailable run roster: "+branch)
def dispatch_once(target,request):
 branch,sha,tree=target
 try:
  head_pin(target,request);no_existing_dispatch(target,request)
  status,_=request(DISPATCH,{"ref":branch,"inputs":{"profile":"daily"}})
  return {"branch":branch,"head":sha,"tree":tree,"profile":"daily","platformScope":"macos-intel-beta-and-dirty-cancel-recovery","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500}
 except (ValueError,OSError,TimeoutError,KeyError,TypeError,AttributeError,IndexError) as e:
  return {"branch":branch,"head":sha,"tree":tree,"profile":"daily","platformScope":"macos-intel-beta-and-dirty-cancel-recovery","httpStatus":None,"requested":False,"ambiguous":True,"errorType":type(e).__name__}
def dispatch_all(request=api):
 preflight(request)
 with concurrent.futures.ThreadPoolExecutor(max_workers=len(TARGETS)) as pool:
  rows=list(pool.map(lambda t:dispatch_once(t,request),TARGETS))
 print(json.dumps({"dispatchReceipts":rows,"actualExecutionNotYetVerified":True}),flush=True)
 need(all(r["requested"] for r in rows),"one or more dispatches not verified; inspect exact runs before retrying")
def main():
 need(sys.argv[1:] in (["scope"],["dispatch"]),"unknown mode")
 verify_scope()
 if sys.argv[1]=="dispatch":dispatch_all()
if __name__=="__main__":main()
