"""One-time exact historical frozen Windows APP001 lifecycle-only dispatch.
No product/current-branch equivalence, App build, package, provider or admission.
"""
import hashlib,json,os,pathlib,subprocess,sys,urllib.error,urllib.parse,urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"
PARENT="e8bbc5c983421d96f52da8076fc903ea77e4402c"
PARENT_TREE="d1a80624dd5c4a49caa88575d9b6ad9935122921"
REF="refs/heads/test/e2e-native-functional-frozen-windows-app-lifecycle-dispatch-20261230"
TARGET="test/e2e-native-functional-frozen-windows-app-lifecycle"
TARGET_SHA="c0bbe15706eb15b9bf83502ab36ff9fb229befe7"
TARGET_TREE="f01e9ccd39cd13ccd2b6d7f12d94651943985ff8"
OLD_SHA="e238896e16814cec2544df68992ffc8e7906ab0c"
OLD_TREE="45689cc2c46ca816a56d2650de283c0c75c71268"
OLD_PARENT="5de60463d96b63ea5ecd042bd20a77a07568fcd1"
# Historical instrumented source only; prior App build reused, no prior case result reused.
CASE_ID="GE-APP-001"
REPO_ID=1460836179;OWNER_ID=1191872
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
SELF="scripts/e2e-one-pass-dispatch.py";TEST="scripts/e2e-one-pass-dispatch.test.py"
FILES={WORKFLOW,SELF,TEST}
TEST_SHA="7f3e1dd0d16f7103053f1c64a68ac356c53b484ae84574c5c2fbb0632496026b"
WORKFLOW_NORMALIZED_SHA="6b92ee5cf407ffadc22a050d33519563ee118ef67942032ee471046fe62dca56"
TARGET_PINS=json.loads(r'''{"scripts/e2e-native-windows-app-restart-scope.py":["100644","51e8b59f0f0af2a2b187a91095d1c0e3c9666254"],"scripts/e2e-native-windows-app-restart-scope.test.py":["100644","d5488ee32938d0efeb740742536f29e232d7e01f"],".github/workflows/e2e-regression.yml":["100644","809fc986c066dd9a04894b3992e6ec0400aba756"],"scripts/e2e-native-windows-app-restart.ps1":["100644","5bbdd4982704f600f4433dec6a412ba93e4b015d"],"scripts/e2e-native-windows-app-restart.test.mjs":["100644","48fdedf8aebfc4e1c97010f4819fcb0b6b264ffa"],"scripts/e2e-native-windows-app-restart-window-proof.test.ps1":["100644","c437e8811a1d02d20048a56a8bf9e75c46f13296"],"scripts/e2e-native-windows-app-restart-owner.ps1":["100644","f244bfeea8a1cfbae193b26470e6598e5d9c63fa"],"scripts/e2e-native-windows-app-restart-window-proof.ps1":["100644","fe5c1cfaed976917e198876077111e571e5d5c7c"],"scripts/e2e-native-windows-app-restart.mjs":["100644","09f9be55328e66a4b60a3207f898b1ecf5490c20"]}''')
TARGET_DELTA=json.loads(r'''{"scripts/e2e-native-windows-app-restart-scope.py":[["100644","071dfe638477d99318757c3bc0ed3e8af36d7ded"],["100644","51e8b59f0f0af2a2b187a91095d1c0e3c9666254"]],"scripts/e2e-native-windows-app-restart-scope.test.py":[["100644","4e944ef5741df1e598e91d8f6b485147253768ea"],["100644","d5488ee32938d0efeb740742536f29e232d7e01f"]],".github/workflows/e2e-regression.yml":[["100644","15dc3fad0a31b835bd9e614a1e4e73ba9dc4fd86"],["100644","809fc986c066dd9a04894b3992e6ec0400aba756"]]}''')
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/e2e-regression.yml/dispatches"
ALL_ZERO="/actions/runs?"+urllib.parse.urlencode({"head_sha":TARGET_SHA,"per_page":2})
MANUAL_ZERO="/actions/workflows/e2e-regression.yml/runs?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":TARGET_SHA,"per_page":2})
TARGET_REF="/git/ref/heads/"+TARGET
COMMITS={PARENT:(PARENT_TREE,["c93e12e7f69605f8c0b6f54a551969469971a1ce"]),OLD_SHA:(OLD_TREE,[OLD_PARENT]),TARGET_SHA:(TARGET_TREE,[OLD_SHA])}
TREES=(OLD_TREE,TARGET_TREE)
GETS={"",TARGET_REF,ALL_ZERO,MANUAL_ZERO}|{"/git/commits/"+k for k in COMMITS}|{"/git/trees/"+k+"?recursive=1" for k in TREES}
BODY={"ref":TARGET,"inputs":{"profile":"daily"}}
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*a):return subprocess.check_output(["/usr/bin/git","-C",str(ROOT),*a],timeout=30).decode().strip()
def verify_event(e,data,head,parents,paths,clean):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","wrong exact runner")
    need(e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER_ID),"wrong canonical owner/repo")
    need(e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_REF")==REF and e.get("GITHUB_REF_TYPE")=="branch" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong unique push event")
    need(e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and e.get("GITHUB_WORKFLOW_SHA")==head==e.get("GITHUB_SHA"),"wrong source/workflow")
    rep=data["repository"];need(rep["id"]==REPO_ID and rep["full_name"]==REPO and rep["owner"]["id"]==OWNER_ID,"wrong event repository")
    need(data["ref"]==REF and data["before"]==PARENT and data["after"]==head and not data.get("created",False) and not data.get("deleted",False) and not data.get("forced",False),"wrong exact seeded nonforce event")
    need(data.get("sender",{}).get("id")==OWNER_ID and e.get("GITHUB_ACTOR_ID")==str(OWNER_ID),"wrong authorized owner actor")
    need(parents==[PARENT] and set(paths)==FILES and len(paths)==len(FILES) and clean,"wrong exact source delta")
def verify_workflow_branch(workflow):
    need(REF=="refs/heads/"+TARGET+"-dispatch-20261230","wrong exact coordinator/target branch relation")
    branch=REF.removeprefix("refs/heads/")
    trigger=("    branches: ["+branch+"]").encode()
    guard=("github.ref == '"+REF+"'").encode()
    need(workflow.splitlines().count(trigger)==1 and workflow.count(guard)==2 and workflow.count(branch.encode())==3,"wrong exact coordinator trigger or event guard branch")
def verify_scope():
    e=os.environ;event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    head=git("rev-parse","HEAD");paths=git("diff","--name-only","--no-renames",PARENT,head).splitlines()
    need(ROOT==pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(strict=True) and git("rev-parse",PARENT+"^{tree}")==PARENT_TREE,"wrong canonical parent workspace")
    verify_event(e,event,head,git("show","-s","--format=%P",head).split(),paths,not git("status","--porcelain","--untracked-files=all"))
    for name in FILES:
        p=ROOT/name;need(p.resolve(strict=True)==p and p.is_file() and git("ls-tree",head,"--",name).startswith("100644 blob "),"wrong exact scope file mode")
    need(sha((ROOT/TEST).read_bytes())==TEST_SHA,"wrong exact scope tests")
    own=sha((ROOT/SELF).read_bytes()).encode();workflow=(ROOT/WORKFLOW).read_bytes()
    need(workflow.count(own)==2 and sha(workflow.replace(own,b"__SOURCE_SHA__"))==WORKFLOW_NORMALIZED_SHA,"wrong normalized coordinator workflow")
    verify_workflow_branch(workflow)
    git("diff","--check",PARENT,head)
    print(json.dumps({"exactScope":True,"target":TARGET_SHA,"historicalWindowsApp001Only":True,"currentBranchEquivalent":False,"appBuild":False,"productionPackage":False,"provider":False,"canonicalAdmission":False}),flush=True)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None
def api(path,body=None):
    need((body is None and path in GETS) or (path==DISPATCH and body==BODY),"unreviewed API path or dispatch body")
    token=os.environ.get("GH_TOKEN","");need(token,"missing job-local Actions token")
    q=urllib.request.Request(API+path,data=None if body is None else json.dumps(body).encode(),headers={"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json","User-Agent":"GitEverything-windows-historical-app001-exact-dispatch"},method="GET" if body is None else "POST")
    try:
        with urllib.request.build_opener(NoRedirect).open(q,timeout=35) as r:
            raw=r.read(4*1024*1024+1);need(len(raw)<=4*1024*1024,"oversize exact API response")
            return r.status,json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:return e.code,None
def get(request,path):
    status,obj=request(path);need(status==200 and type(obj) is dict,"exact metadata unavailable: "+path)
    return obj
def ref_pin(request,path,name,head):
    o=get(request,path)
    need(o.get("ref")==name and o.get("object",{}).get("type")=="commit" and o.get("object",{}).get("sha")==head,"reviewed ref moved: "+name)
def live_scope(request):
    r=get(request,"")
    need(r.get("id")==REPO_ID and r.get("owner",{}).get("id")==OWNER_ID and r.get("full_name")==REPO and r.get("default_branch")=="master","wrong live canonical repository")
    ref_pin(request,TARGET_REF,"refs/heads/"+TARGET,TARGET_SHA)
def raw_commit(request,ref):
    o=get(request,"/git/commits/"+ref);tree,parents=COMMITS[ref]
    need(o.get("sha")==ref and o.get("tree",{}).get("sha")==tree and [p["sha"] for p in o.get("parents",[])]==parents,"wrong immutable source parent/tree")
def full_tree(request,ref):
    o=get(request,"/git/trees/"+ref+"?recursive=1");need(o.get("sha")==ref and o.get("truncated") is False,"incomplete source tree")
    result={}
    for x in o["tree"]:
        if x["type"]=="tree":continue
        need(x["type"] in ("blob","commit") and x["path"] not in result,"wrong source tree member")
        result[x["path"]]=[x["mode"],x["sha"]]
    return result
def delta(a,b):return {k:[a.get(k),b.get(k)] for k in a.keys()|b.keys() if a.get(k)!=b.get(k)}
def verify_trees(request):
    for ref in COMMITS:raw_commit(request,ref)
    a,t=(full_tree(request,k) for k in TREES)
    need(len(t)==len(a) and delta(a,t)==TARGET_DELTA and len(TARGET_DELTA)==3 and len(TARGET_PINS)==9 and all(t.get(k)==v for k,v in TARGET_PINS.items()),"wrong exact target fixture/control scope")
def zero(request):
    for path in (ALL_ZERO,MANUAL_ZERO):
        r=get(request,path);need(r.get("total_count")==0 and r.get("workflow_runs")==[],"existing or unavailable target dispatch; no repeat")
def preflight(request):
    live_scope(request);verify_trees(request);zero(request)
def dispatch_once(request=api):
    preflight(request)
    live_scope(request);zero(request)
    try:status,_=request(DISPATCH,BODY)
    except (OSError,TimeoutError,ValueError) as exc:
        print(json.dumps({"requested":False,"ambiguous":True,"errorType":type(exc).__name__}),flush=True);raise ValueError("dispatch unverified; inspect exact runs, no retry") from None
    receipt={"target":TARGET_SHA,"profile":"daily","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500,"historicalWindowsApp001Only":True,"currentBranchEquivalent":False,"historicalAdmission":False,"productionPackage":False,"actualExecutionNotYetVerified":True,"appBuild":False,"provider":False,"caseId":CASE_ID,"systemRuntimeChanged":False,"historicalProducerReusePlanned":True}
    print(json.dumps(receipt),flush=True);need(status==204,"dispatch not verified; inspect exact runs, no retry")
def main():
    need(sys.argv[1:] in (["scope"],["dispatch"]),"wrong sole mode")
    verify_scope()
    if sys.argv[1]=="dispatch":dispatch_once()
if __name__=="__main__":main()
