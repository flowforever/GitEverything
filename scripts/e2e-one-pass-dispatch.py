"""One-time exact official Windows fixed runtime acquisition-only dispatch.
No product/current-branch equivalence, App build, package, provider or admission.
"""
import hashlib,json,os,pathlib,subprocess,sys,urllib.error,urllib.parse,urllib.request
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"
PARENT="e505943ebc2ccdc30e640a51a8194730353bbac3"
PARENT_TREE="1bedf57cf03e851deb36c5cae8e877a5e7091d70"
SEED="e8bbc5c983421d96f52da8076fc903ea77e4402c"
SEED_TREE="d1a80624dd5c4a49caa88575d9b6ad9935122921"
REF="refs/heads/test/e2e-windows-webview2-fixed-runtime-acquisition-dispatch-20261230"
TARGET="test/e2e-windows-webview2-fixed-runtime-acquisition"
TARGET_SHA="a5ce2f2cea15c5a226a521af4bb84ba394fd126f"
TARGET_TREE="8a6d8c79b9299a291bc0fa2c036e505be4dd0aea"
OLD_SHA="993793428bf4eb42db9dbfd46f4ecba07d24214d"
OLD_TREE="ea6ba77042c0134525bd9f7bfb4fd294f9dbc41f"
# Acquisition-only, exact official source; no prior App or runtime result is reused.
CAB_VERSION="159.0.4402.78"
REPO_ID=1460836179;OWNER_ID=1191872
WORKFLOW=".github/workflows/e2e-one-pass-dispatch.yml"
SELF="scripts/e2e-one-pass-dispatch.py";TEST="scripts/e2e-one-pass-dispatch.test.py"
FILES={WORKFLOW,SELF,TEST}
TEST_SHA="38d0c0a7bfbd153d6aa1e08baf7c57de68e9ba6b5dcdd073707591df97dd97c6"
WORKFLOW_NORMALIZED_SHA="d020f48eb16ca0f1f8f0993606e0316472daabad4e43f1b2b10856a3fa1efdaa"
TARGET_PINS=json.loads(r'''{"scripts/e2e-windows-webview2-fixed-acquisition.py":["100644","6efe49f303188993f662096953d380f054989c76"],"scripts/e2e-windows-webview2-fixed-acquisition.test.py":["100644","ab7c3e62b1ff675d3d4ff2ece54628d9b575d836"],"scripts/e2e-windows-webview2-fixed-acquisition-scope.py":["100644","ce04bf8b369d6238ee6fa4119ead22e59b84dfbd"],"scripts/e2e-windows-webview2-fixed-acquisition-scope.test.py":["100644","ce43447e53f3fcb27725d4e6d8d297b0e8cfbb0c"],".github/workflows/e2e-regression.yml":["100644","dbd56fc9bb6fb0e2c09d516d4f0f9c75af72462b"]}''')
TARGET_DELTA=json.loads(r'''{"scripts/e2e-windows-webview2-fixed-acquisition.py":[["100644","b5c25be76743ce6cfd947bd3e4fde7f4d43a5bad"],["100644","6efe49f303188993f662096953d380f054989c76"]],"scripts/e2e-windows-webview2-fixed-acquisition.test.py":[["100644","56df0e14e956e14b21b34d0ffff5bf8ee6749412"],["100644","ab7c3e62b1ff675d3d4ff2ece54628d9b575d836"]],"scripts/e2e-windows-webview2-fixed-acquisition-scope.py":[["100644","948f13b03047e94475b78197d9db65416dacfd1b"],["100644","ce04bf8b369d6238ee6fa4119ead22e59b84dfbd"]],"scripts/e2e-windows-webview2-fixed-acquisition-scope.test.py":[["100644","0c8ed702564792255256ed145f71c98e51a53f42"],["100644","ce43447e53f3fcb27725d4e6d8d297b0e8cfbb0c"]],".github/workflows/e2e-regression.yml":[["100644","25443cef6ef98b58fab90635fc911dae759c8d4d"],["100644","dbd56fc9bb6fb0e2c09d516d4f0f9c75af72462b"]]}''')
API="https://api.github.com/repos/"+REPO
DISPATCH="/actions/workflows/e2e-regression.yml/dispatches"
ALL_ZERO="/actions/runs?"+urllib.parse.urlencode({"head_sha":TARGET_SHA,"per_page":2})
MANUAL_ZERO="/actions/workflows/e2e-regression.yml/runs?"+urllib.parse.urlencode({"event":"workflow_dispatch","head_sha":TARGET_SHA,"per_page":2})
TARGET_REF="/git/ref/heads/"+TARGET
COMMITS={SEED:(SEED_TREE,["c93e12e7f69605f8c0b6f54a551969469971a1ce"]),PARENT:(PARENT_TREE,[SEED]),OLD_SHA:(OLD_TREE,[SEED]),TARGET_SHA:(TARGET_TREE,[OLD_SHA])}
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
    print(json.dumps({"exactScope":True,"target":TARGET_SHA,"fixedRuntimeAcquisitionOnly":True,"currentBranchEquivalent":False,"appBuild":False,"productionPackage":False,"provider":False,"canonicalAdmission":False}),flush=True)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None
def api(path,body=None):
    need((body is None and path in GETS) or (path==DISPATCH and body==BODY),"unreviewed API path or dispatch body")
    token=os.environ.get("GH_TOKEN","");need(token,"missing job-local Actions token")
    q=urllib.request.Request(API+path,data=None if body is None else json.dumps(body).encode(),headers={"Accept":"application/vnd.github+json","Authorization":"Bearer "+token,"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json","User-Agent":"GitEverything-windows-fixed-runtime-exact-dispatch"},method="GET" if body is None else "POST")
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
    need(len(t)==len(a) and delta(a,t)==TARGET_DELTA and len(TARGET_DELTA)==5 and len(TARGET_PINS)==5 and all(t.get(k)==v for k,v in TARGET_PINS.items()),"wrong exact target fixture/control scope")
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
    receipt={"target":TARGET_SHA,"profile":"daily","httpStatus":status,"requested":status==204,"ambiguous":status==429 or status>=500,"fixedRuntimeAcquisitionOnly":True,"currentBranchEquivalent":False,"historicalAdmission":False,"productionPackage":False,"actualExecutionNotYetVerified":True,"appBuild":False,"provider":False,"cabVersion":CAB_VERSION,"systemRuntimeChanged":False,"runtimeQualified":False}
    print(json.dumps(receipt),flush=True);need(status==204,"dispatch not verified; inspect exact runs, no retry")
def main():
    need(sys.argv[1:] in (["scope"],["dispatch"]),"wrong sole mode")
    verify_scope()
    if sys.argv[1]=="dispatch":dispatch_once()
if __name__=="__main__":main()
