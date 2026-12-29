"""One-time same-repository Actions dispatch for independently reviewed exact sources.
No site login, personal access token, release, branch edit or build in this coordinator.
Requests exactly one separately reviewed PR380 focused horizontal Markdown Chromium diagnostic; no App/driver/installer build.
"""
import concurrent.futures, json, os, pathlib, subprocess, sys, urllib.error, urllib.parse, urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER_ID=1191872
PARENT="e8bbc5c983421d96f52da8076fc903ea77e4402c"
REF="refs/heads/test/e2e-pr380-horizontal-markdown-diagnostic-dispatch-v2-20261229"
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
FILES={WORKFLOW,"scripts/e2e-one-pass-dispatch.py","scripts/e2e-one-pass-dispatch.test.py"}
TARGETS=(
 ("test/e2e-pr380-horizontal-markdown-diagnostic-v2","e71e6994f9185fae208713d227a80c9c42f8042a","134c9486b42755c4fe31e65583566c08c943e1aa"),
)
PRIOR_TARGET="2eaabcea9a5b0858d8efe780b51f58125843c559"
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/e2e-performance-pair.yml/dispatches"
LIST="/actions/workflows/e2e-performance-pair.yml/runs"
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
 print(json.dumps({"exactScope":True,"candidateHeads":len(TARGETS),"appBuildInCoordinator":False,"focusedChromiumFixtureOnly":True,"nativeAppBuild":False,"release":False}),flush=True)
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
 need(target==TARGETS[0],"wrong exact horizontal Markdown target")
 status,obj=request("/git/ref/heads/"+urllib.parse.quote(branch,safe="/"))
 need(status==200 and obj["ref"]=="refs/heads/"+branch and obj["object"]["type"]=="commit" and obj["object"]["sha"]==sha,"candidate branch moved: "+branch)
 status,obj=request("/git/commits/"+sha)
 need(status==200 and obj.get("sha")==sha and obj.get("tree",{}).get("sha")==tree and [p.get("sha") for p in obj.get("parents",[])]==[PRIOR_TARGET],"horizontal Markdown tree or ancestry differs")
def product_context(request):
 status,obj=request("/actions/workflows/e2e-performance-pair.yml")
 need(status==200 and obj["id"]==469853986 and obj["path"]==".github/workflows/e2e-performance-pair.yml" and obj["state"]=="active","registered workflow changed")
 status,obj=request("/actions/runs/52575949512")
 need(status==200 and (obj["id"],obj["head_sha"],obj["path"],obj["event"],obj["run_attempt"],obj["status"],obj["conclusion"])==(52575949512,"08a6f344dc2344dbd9106eb2896147b867ff9944",".github/workflows/e2e-one-pass-dispatch.yml","push",1,"completed","failure"),"prior rejected coordinator not exact")
 status,obj=request(LIST+"?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":"1dcd71125bd7fc2517cffe3a55297f8ef29f6e8f","per_page":2}))
 need(status==200 and obj["total_count"]==0 and not obj["workflow_runs"],"prior diagnostic already ran or unavailable")
 status,obj=request("/git/ref/heads/master")
 need(status==200 and obj["ref"]=="refs/heads/master" and obj["object"]["type"]=="commit" and obj["object"]["sha"]==PARENT,"reviewed master moved")
 status,obj=request("/pulls/380")
 need(status==200 and obj["number"]==380 and obj["state"]=="open" and obj["draft"] is False and obj["base"]["sha"]==PARENT and obj["head"]["sha"]==PRIOR_TARGET and obj["base"]["repo"]["id"]==REPO_ID and obj["head"]["repo"]["id"]==REPO_ID,"reviewed PR source moved")
def preflight(request):
 product_context(request)
 need(len(TARGETS)==1 and TARGETS[0]==("test/e2e-pr380-horizontal-markdown-diagnostic-v2","e71e6994f9185fae208713d227a80c9c42f8042a","134c9486b42755c4fe31e65583566c08c943e1aa"),"wrong fixed horizontal Markdown target")
 head_pin(TARGETS[0],request);no_existing_dispatch(TARGETS[0],request)
def no_existing_dispatch(target,request):
 branch,sha,_=target
 status,obj=request(LIST+"?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":sha,"per_page":2}))
 need(status==200 and obj["total_count"]==0 and not obj["workflow_runs"],"existing dispatch or unavailable run roster: "+branch)
def dispatch_once(target,request):
 branch,sha,tree=target
 try:
  product_context(request);head_pin(target,request);no_existing_dispatch(target,request)
  status,_=request(DISPATCH,{"ref":branch,"inputs":{"candidate_sha":PRIOR_TARGET}})
  return {"branch":branch,"head":sha,"tree":tree,"candidate_sha":PRIOR_TARGET,"platformScope":"linux-horizontal-markdown-fixture-only","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500}
 except (ValueError,OSError,TimeoutError,KeyError,TypeError,AttributeError,IndexError) as e:
  return {"branch":branch,"head":sha,"tree":tree,"candidate_sha":PRIOR_TARGET,"platformScope":"linux-horizontal-markdown-fixture-only","httpStatus":None,"requested":False,"ambiguous":True,"errorType":type(e).__name__}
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
