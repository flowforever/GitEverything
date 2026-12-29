"""One-time same-repository Actions dispatch for independently reviewed exact sources.
No site login, personal access token, release, branch edit or build in this coordinator.
Requests exactly one separately reviewed partial package-only workflow.
"""
import concurrent.futures, datetime, json, os, pathlib, subprocess, sys, urllib.error, urllib.parse, urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER_ID=1191872
PARENT="451178ee5276f644dbaa52ae249d1614aafba603"
REF="refs/heads/test/plugin-preview-v5-linux-recovery-package-dispatch-timeout-20261229"
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
FILES={WORKFLOW,"scripts/e2e-one-pass-dispatch.py","scripts/e2e-one-pass-dispatch.test.py"}
TARGETS=(
 ("experiment/plugin-refactor-worker-candidate-linux-recovery","00ebce926908002709c1f24b6b38d7e4924ac0d3","11d5d6f972422519b225cee4a256d69048c9d0f8"),
)
PRIOR_TARGET="f1717812f69866f3964af6295fad5903d070853b"
PRIOR_COORD_RUN=52474343891
PRIOR_COORD_HEAD="7e8587ca65bfd11895ed79f7b7d6a8fd230e232d"
PRIOR_COORD_REF="test/plugin-preview-v5-linux-recovery-package-dispatch-20261229"
PRIOR_DISPATCH_JOB=162333448004
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/push-preview.yml/dispatches"
LIST="/actions/workflows/push-preview.yml/runs"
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
 print(json.dumps({"exactScope":True,"candidateHeads":len(TARGETS),"appBuildInCoordinator":False,"partialPackageDispatchOnly":True,"windows":False,"release":False}),flush=True)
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
 need(target==TARGETS[0],"wrong exact partial package target")
 status,obj=request("/git/ref/heads/"+urllib.parse.quote(branch,safe="/"))
 need(status==200 and obj["ref"]=="refs/heads/"+branch and obj["object"]["type"]=="commit" and obj["object"]["sha"]==sha,"candidate branch moved: "+branch)
 status,obj=request("/git/commits/"+sha)
 need(status==200 and obj.get("sha")==sha and obj.get("tree",{}).get("sha")==tree and [p.get("sha") for p in obj.get("parents",[])]==[PRIOR_TARGET],"candidate package tree or ancestry differs")
def preflight(request):
 need(len(TARGETS)==1 and TARGETS[0]==("experiment/plugin-refactor-worker-candidate-linux-recovery","00ebce926908002709c1f24b6b38d7e4924ac0d3","11d5d6f972422519b225cee4a256d69048c9d0f8"),"wrong fixed partial package target")
 head_pin(TARGETS[0],request);no_existing_dispatch(TARGETS[0],request)
def no_existing_dispatch(target,request):
 branch,sha,_=target
 status,obj=request(LIST+"?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":sha,"per_page":2}))
 need(status==200 and obj["total_count"]==0 and not obj["workflow_runs"],"existing dispatch or unavailable run roster: "+branch)
def dispatch_once(target,request):
 branch,sha,tree=target
 try:
  head_pin(target,request);no_existing_dispatch(target,request)
  status,_=request(DISPATCH,{"ref":branch,"inputs":{"expected_source":sha,"expected_tree":tree,"candidate_only":True}})
  return {"branch":branch,"head":sha,"tree":tree,"candidateOnly":True,"platformScope":"linux-only-recovery","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500}
 except (ValueError,OSError,TimeoutError,KeyError,TypeError,AttributeError,IndexError) as e:
  return {"branch":branch,"head":sha,"tree":tree,"candidateOnly":True,"platformScope":"linux-only-recovery","httpStatus":None,"requested":False,"ambiguous":True,"errorType":type(e).__name__}
def prior_checkout_timeout(request):
 status,r=request(f"/actions/runs/{PRIOR_COORD_RUN}")
 need(status==200 and r.get("id")==PRIOR_COORD_RUN and r.get("head_sha")==PRIOR_COORD_HEAD and r.get("head_branch")==PRIOR_COORD_REF and r.get("event")=="push" and r.get("run_attempt")==1 and r.get("status")=="completed" and r.get("conclusion")=="cancelled" and r.get("path")==WORKFLOW and r.get("repository",{}).get("id")==REPO_ID and r.get("head_repository",{}).get("id")==REPO_ID,"wrong previous exact cancelled coordinator")
 status,j=request(f"/actions/jobs/{PRIOR_DISPATCH_JOB}")
 need(status==200 and j.get("id")==PRIOR_DISPATCH_JOB and j.get("run_id")==PRIOR_COORD_RUN and j.get("head_sha")==PRIOR_COORD_HEAD and j.get("name")=="dispatch" and j.get("status")=="completed" and j.get("conclusion")=="cancelled","wrong previous cancelled dispatcher")
 steps=j.get("steps",[]);by={s.get("name"):s for s in steps}
 checkout=by.get("Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",{});dispatch=by.get("Dispatch only independently reviewed failed-Linux-only V5 candidate",{})
 try:
  elapsed=(datetime.datetime.fromisoformat(checkout["completed_at"].replace("Z","+00:00"))-datetime.datetime.fromisoformat(j["started_at"].replace("Z","+00:00"))).total_seconds()
 except (ValueError,KeyError,TypeError):raise ValueError("missing exact previous checkout timeout timestamps")
 need(len(by)==len(steps) and checkout.get("status")=="completed" and checkout.get("conclusion")=="cancelled" and dispatch.get("status")=="completed" and dispatch.get("conclusion")=="skipped" and 295<=elapsed<=305,"previous coordinator may have posted or not timed out")
 status,annotations=request(f"/check-runs/{PRIOR_DISPATCH_JOB}/annotations")
 need(status==200 and isinstance(annotations,list) and len(annotations)==2 and {a.get("message") for a in annotations}=={"The job has exceeded the maximum execution time of 5m0s","The operation was canceled."} and all(a.get("annotation_level")=="failure" for a in annotations),"previous failure not confirmed as exact infrastructure timeout")
 return {"priorRun":PRIOR_COORD_RUN,"priorDispatchJob":PRIOR_DISPATCH_JOB,"checkoutCancelledAfterSeconds":elapsed,"dispatchStepSkipped":True,"officialTimeoutAnnotationVerified":True}
def dispatch_all(request=api):
 print(json.dumps(prior_checkout_timeout(request)),flush=True)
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
