"""One-time same-repository Actions dispatch for independently reviewed exact sources.
No site login, personal access token, release, branch edit or build in this coordinator.
Requests exactly one separately reviewed Pi resume fence exact9 native validation; no app/Worker/package build.
"""
import concurrent.futures, json, os, pathlib, subprocess, sys, urllib.error, urllib.parse, urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER_ID=1191872
PARENT="c93e12e7f69605f8c0b6f54a551969469971a1ce"
REF="refs/heads/test/plugin-pi-resume-fence-native-checkout-recovery-dispatch-20261229"
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
FILES={WORKFLOW,"scripts/e2e-one-pass-dispatch.py","scripts/e2e-one-pass-dispatch.test.py"}
TARGETS=(
 ("test/plugin-pi-resume-fence-native","f5fc079f3cd6c9d2c871d24403bd06a6a9128cbc","52fe2dce91a3eabaf716c8600a8023c799e81538"),
)
PRIOR_TARGET="1fb346753f52903923f45a580ab6d3483da3b870"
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
 print(json.dumps({"exactScope":True,"candidateHeads":len(TARGETS),"appBuildInCoordinator":False,"affectedNativeOnly":True,"windows":True,"release":False}),flush=True)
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
# The original attempt never reached scope Python or dispatch. Require the
# exact terminal attempt and both jobs again immediately before a single POST.
OLD_RUN=52545505328
OLD_HEAD="d322ca2b99e011abca2deddcd3caebaf5d585af7"
OLD_BRANCH="test/plugin-pi-resume-fence-native-dispatch-20261229"
def prior_cancelled(request):
 status,obj=request("/actions/runs/"+str(OLD_RUN))
 need(status==200 and obj.get("id")==OLD_RUN and obj.get("head_sha")==OLD_HEAD and obj.get("head_branch")==OLD_BRANCH and obj.get("repository",{}).get("id")==REPO_ID and obj.get("head_repository",{}).get("id")==REPO_ID and obj.get("event")=="push" and obj.get("run_attempt")==1 and obj.get("status")=="completed" and obj.get("conclusion")=="cancelled","original coordinator not exact terminal cancelled attempt")
 status,obj=request("/actions/runs/"+str(OLD_RUN)+"/jobs?filter=latest&per_page=10")
 need(status==200 and obj.get("total_count")==2 and len(obj.get("jobs",[]))==2,"original coordinator job roster differs")
 jobs={j.get("id"):j for j in obj["jobs"]}
 need(set(jobs)=={162574040867,162577270086},"original coordinator job identity differs")
 scope=jobs[162574040867];dispatch=jobs[162577270086]
 need(all(j.get("run_id")==OLD_RUN and j.get("head_sha")==OLD_HEAD and j.get("status")=="completed" for j in jobs.values()) and scope.get("name")=="scope" and scope.get("conclusion")=="cancelled" and dispatch.get("name")=="dispatch" and dispatch.get("conclusion")=="skipped" and not dispatch.get("steps"),"original coordinator reached dispatch or is still active")
 steps={x.get("name"):(x.get("status"),x.get("conclusion")) for x in scope.get("steps",[])}
 need(len(steps)==len(scope.get("steps",[])) and steps.get("Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1")==("completed","cancelled") and steps.get("Run python3 -B scripts/e2e-one-pass-dispatch.test.py")==("completed","skipped") and steps.get("Run python3 -B scripts/e2e-one-pass-dispatch.py scope")==("completed","skipped"),"original cancellation not before scope/dispatch")
def preflight(request):
 need(len(TARGETS)==1 and TARGETS[0]==("test/plugin-pi-resume-fence-native","f5fc079f3cd6c9d2c871d24403bd06a6a9128cbc","52fe2dce91a3eabaf716c8600a8023c799e81538"),"wrong fixed grouped native target")
 prior_cancelled(request);head_pin(TARGETS[0],request);no_existing_dispatch(TARGETS[0],request)
def no_existing_dispatch(target,request):
 branch,sha,_=target
 status,obj=request(LIST+"?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":sha,"per_page":2}))
 need(status==200 and obj["total_count"]==0 and not obj["workflow_runs"],"existing dispatch or unavailable run roster: "+branch)
def dispatch_once(target,request):
 branch,sha,tree=target
 try:
  head_pin(target,request);prior_cancelled(request);no_existing_dispatch(target,request)
  status,_=request(DISPATCH,{"ref":branch,"inputs":{"profile":"refactor-baseline"}})
  return {"branch":branch,"head":sha,"tree":tree,"profile":"refactor-baseline","platformScope":"linux3-windows3-macos3-exact-affected-native-only","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500}
 except (ValueError,OSError,TimeoutError,KeyError,TypeError,AttributeError,IndexError) as e:
  return {"branch":branch,"head":sha,"tree":tree,"profile":"refactor-baseline","platformScope":"linux3-windows3-macos3-exact-affected-native-only","httpStatus":None,"requested":False,"ambiguous":True,"errorType":type(e).__name__}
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
