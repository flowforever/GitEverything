"""Private NOT-YET-RUNNABLE exact isolated C/R workflow dispatcher template.
One normal POST only from a separately approved owner repo Action; no retry,
no fallback auth/provider, no ref writes, no package/native builds.
"""
import hashlib,json,os,pathlib,re,subprocess,urllib.request,urllib.error
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
DEV="refs/heads/experiment/plugin-refactor-integrated-source-v5"
BASE="d57a7285f1432c3021add6d38d1de92c1d357bcf";BASE_TREE="5be89c5001ead7853ea4ac9c580827f866ba1259"
PRIOR="7cd60b6dd4b78d6a8a629f3a06610d58c3b3ee73";PRIOR_TREE="546f26f3535b40f00f3d4bbd42c320b90bc9b0e1"
TARGET_BRANCH="test/refactor-current-parity-only"
TARGET="2dac7ca1589e17ccf6afdc6be7e680ac2074b90c";TARGET_TREE="def80c31e3e90332b452833a15b8df05f55b0f94"
COORD_BRANCH="test/refactor-current-parity-dispatch-2dac7ca"
COORD_PARENT="2dac7ca1589e17ccf6afdc6be7e680ac2074b90c"
WORKFLOW=".github/workflows/e2e-regression.yml"
WORKFLOW_ID=469074850
PINS={
  "changelog.d/fixed-review-window-reopen-selection.md": "92aac58a332f6ab7c2a2a28a5bb6c09d49d0ebad",
  "scripts/pr-section-pick.test.mjs": "4b1225b5d0fc1087588936f1ca2092946033cd03",
  "src/features/pulls/RemotePrView.tsx": "439b307972b9e56436d38e681f8f96260b4b7852",
  "src/features/pulls/RemotePrViewParts.tsx": "b065ab31e567a65ee8ae3bc8bdccdb424753edea",
  "src/features/repository/RepositoryView.tsx": "558a987678a35cae64d74dc98975e14f74318f9a",
  "src/features/review-windows/closed-selection.ts": "ad6a1d2de88cd7472bd7f5a9e214983c204058f2",
  "src/features/review-windows/DetachedReviewWindow.tsx": "f82685a4d2a155b6cd37f32a7a023026336f1a65",
  "src/features/review-windows/useReviewWindows.ts": "6f88ab031a3543c50fde86fd36a5084932e75ee1",
  "src/lib/i18n/zh-CN.ts": "043772a4991609400700852b0b248a38548b0e08",
  "src/lib/stores/ui.ts": "2b5a2240bdc91543a9808389e1f9cb39e9e95ac4",
  "src/lib/stores/work-documents.ts": "0c51409a54a337707aa491bbd08f7de5f172ee12",
  "src/test/mr-refresh-retained-comparison.test.tsx": "6a489082750c215de128b1c779c40ab41415832f",
  "src/test/review-window-handoff.test.ts": "8493daf4ae83cbf52aa92cf65e366235843a1f62",
  "test/apple-repo-browser/agent-observation-scope-fixture.html": "d8ffcb986061e6f88e2988c7619f56939a649715",
  "test/apple-repo-browser/agent-observation-scope-fixture.tsx": "c6f9f3e8c2a7589602840062c78e1330ab9d583a",
  "test/apple-repo-browser/agent-observation-scope-journey.mjs": "93af64a5fa2867013dc0bd18f36449a6569e65db",
  "test/apple-repo-browser/palette-focus-check.mjs": "c6d3c0c5dc7e91bb6e6faea40e350cad9c90189e",
  "test/apple-repo-browser/palette-focus-journey.mjs": "5cfb499a363b071e63c93985955352fe76c0b621",
  "test/apple-repo-browser/palette-focus-regression.mjs": "0c727cef2ddc3ea0854226a3308af5cc2ba9d035",
  "test/apple-repo-browser/tools-integrations-journey-fixture.html": "1419110bcdafae4d49a42ea45d67ef59f95e5856",
  "test/apple-repo-browser/tools-integrations-journey-fixture.tsx": "8711326e602c2901a7d27289e887a5139c24d965",
  "test/apple-repo-browser/tray-activity-semantic-check.mjs": "ed717d63a5b51f7b788830c0f95311821754d93b",
  "test/apple-repo-browser/tray-activity-semantic.html": "2d653d1c5d4681e46bc9dcdb7c3454ca8dacda04",
  "test/apple-repo-browser/tray-activity-semantic.tsx": "454d4d58feab91534b473bd10906124430f67a70",
  "test/apple-review-browser/check-preferences.mjs": "4d717a546adf32953b4491a831e28280bf8f22c2",
  "test/apple-review-browser/check.mjs": "4976e7e0d73f2175c27f78f3664bc127e8ad31df",
  "test/apple-review-browser/file-navigation-keys.mjs": "fa7ab0e1aa606f6ac8619f9f5198a461785f8d41",
  "test/apple-review-browser/fixture.tsx": "03c829161481b89f55756c2357a922d1c821421a",
  "test/apple-review-browser/markdown-quiet.mjs": "3fd6c075184f87ff5bbea05e27af24a3b7a30780",
  "test/apple-review-browser/markdown-quiet.test.mjs": "79e1edceeebb6ed83148c13abe5cb913768fe724",
  "test/apple-review-browser/mr-refresh/check.mjs": "00e268853b92c219fbddf5e523d1f9a07c277a11",
  "test/apple-review-browser/mr-refresh/fixture.html": "d0ea8b00682bb06f98bd1ae1679b21908e3a2da7",
  "test/apple-review-browser/mr-refresh/fixture.tsx": "1f4fb66f1b82589f01f20cfc822a42c55ebe1bb8",
  "test/apple-review-browser/two-code-hunks-check.mjs": "431645ac8f9b728f3d41557d88db7ff910b691c5",
  "test/apple-review-browser/two-code-hunks-journey.mjs": "ffcd72e903331610477817ff57f5d86aa081e3a8",
  "test/e2e/catalog/cases.json": "97b1138ae1f2de453501ecca8cca5cbac8e11094",
  "test/e2e/changes/mr-close-reopen-selection-retention.json": "fbae6e0f12aba8673f62a7f106613802d270b563",
  "scripts/refactor-parity-scope.py": "24f44231407ca490098cd7c5945c957bbf30b109",
  "scripts/refactor-parity-source-renderer.mjs": "0cdbc1e8cca0236a01f8f9dd79a3152073f9b6e3",
  "scripts/refactor-parity-criteria-map.json": "36996cc6244cd2988a51e1e2106c24a0df6c4d2f",
  "scripts/refactor-parity-scope.json": "3fac219d93d626c7624d837b67a87947d60937af",
  ".github/workflows/e2e-regression.yml": "b0a814841576353fdd2a63f71ca73287b7b629e3"
}
CORRECTIVE_PUSH=None # actual corrected ref has no run of any event; any existing run aborts
SELF="scripts/refactor-parity-dispatch-once.py"
COORD_WF=".github/workflows/refactor-parity-dispatch-once.yml"
COORD_WF_NORMALIZED_SHA="05fe5eb81d0b0c5ff6058e17f7de32a55aa0dc550766a5de94554a7e0efdf801"
HEX40=re.compile("[0-9a-f]{40}");HEX64=re.compile("[0-9a-f]{64}")
def need(ok,m):
    if not ok:raise ValueError(m)
def git(*a):return subprocess.check_output(["git","-C",str(ROOT),*a],timeout=30)
def rev(*a):return git(*a).decode().strip()
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**k):raise ValueError("unexpected API redirect")
def call(path,method="GET",payload=None):
    need(path.startswith("/repos/"+REPO+"/") or path=="/repos/"+REPO,"foreign API path")
    need(method in ("GET","POST"),"forbidden API method")
    if method=="POST":need(path=="/repos/"+REPO+"/actions/workflows/e2e-regression.yml/dispatches","forbidden POST")
    req=urllib.request.Request("https://api.github.com"+path, data=json.dumps(payload,separators=(",",":")).encode() if payload is not None else None,headers={"Accept":"application/vnd.github+json","Authorization":"Bearer "+os.environ["GH_TOKEN"],"X-GitHub-Api-Version":"2022-11-28","Content-Type":"application/json"},method=method)
    try:
        with urllib.request.build_opener(NoRedirect).open(req,timeout=30) as r:
            b=r.read(4*1024*1024+1)
            need(len(b)<=4*1024*1024,"oversized API receipt")
            if method=="POST":need(r.status==204 and b==b"","unexpected dispatch response");return None
            need(r.status==200,"unexpected read response");return json.loads(b)
    except urllib.error.HTTPError as e:
        raise ValueError("exact API request refused HTTP "+str(e.code)) from None
def get(part):return call("/repos/"+REPO+"/"+part)
def sha(b):return hashlib.sha256(b).hexdigest()
def raw_commit(commit,tree,parents):
    x=get("git/commits/"+commit);need(x["sha"]==commit and x["tree"]["sha"]==tree and [p["sha"] for p in x["parents"]]==parents,"wrong actual commit immutable identity");return x
def branch(name):
    x=get("git/ref/heads/"+name);need(x["ref"]=="refs/heads/"+name and x["object"]["type"]=="commit","wrong exact branch ref");return x["object"]["sha"]
def runs(commit):
    d=get("actions/runs?head_sha="+commit+"&per_page=100")
    need(type(d["total_count"]) is int and d["total_count"]==len(d["workflow_runs"])<=100,"incomplete run list")
    need(len({x["id"] for x in d["workflow_runs"]})==len(d["workflow_runs"]),"duplicate run")
    return d["workflow_runs"]
def jobs(run):
    d=get("actions/runs/"+str(run)+"/attempts/1/jobs?per_page=100")
    need(d["total_count"]==len(d["jobs"])<=100,"incomplete jobs");return d["jobs"]
def no_artifacts(run):
    d=get("actions/runs/"+str(run)+"/artifacts?per_page=100");need(d["total_count"]==0 and d["artifacts"]==[],"unexpected artifact")
def common_push(x,commit,run):
    need(x["id"]==run and x["head_sha"]==commit and x["head_branch"]==TARGET_BRANCH and x["event"]=="push" and x["run_attempt"]==1 and x["status"]=="completed" and x["conclusion"]=="failure" and x["repository"]["id"]==RID and x["head_repository"]["id"]==RID,"foreign or active push")
    need(x["path"].split("@")[0]==WORKFLOW,"wrong push workflow")
def inert_prior():
    run=52674254102
    a=runs(PRIOR);need(len(a)==1,"prior candidate must have exactly one actual run")
    x=get("actions/runs/"+str(run));common_push(x,PRIOR,run)
    need(a[0]["id"]==run and x["workflow_id"]==469074850 and x["check_suite_id"]==142454603311 and x["created_at"]==x["updated_at"]=="2026-12-30T03:51:07Z","wrong exact invalid push receipt")
    need(jobs(run)==[],"prior push executed a job");no_artifacts(run)
    k=get("check-suites/142454603311/check-runs");need(k["total_count"]==0 and k["check_runs"]==[],"unexpected prior check-run")
def corrective_runs():
    a=runs(TARGET)
    need(not any(x["event"]=="workflow_dispatch" for x in a),"manual run already exists")
    if CORRECTIVE_PUSH is None:need(a==[],"unexpected corrective run");return
    # Only after independent actual hosted proof; pin exact workflow id, run id,
    # job id/step roster/exit and every skipped job by immutable receipt.
    need(len(a)==1 and a[0]["id"]==CORRECTIVE_PUSH["run"],"unexpected corrective run roster")
    x=get("actions/runs/"+str(CORRECTIVE_PUSH["run"]));common_push(x,TARGET,CORRECTIVE_PUSH["run"])
    need(x["workflow_id"]==CORRECTIVE_PUSH["workflow_id"] and x["check_suite_id"]==CORRECTIVE_PUSH["check_suite_id"],"wrong corrective push identity")
    j=jobs(x["id"]);actual=[{"id":i["id"],"name":i["name"],"conclusion":i["conclusion"],"steps":[{"name":s["name"],"conclusion":s["conclusion"]} for s in i.get("steps",[])]} for i in j]
    need(actual==CORRECTIVE_PUSH["jobs"],"wrong actual inert corrective scope job roster")
    no_artifacts(x["id"])
def exact_tree():
    x=get("git/trees/"+TARGET_TREE+"?recursive=1")
    need(x["sha"]==TARGET_TREE and x["truncated"] is False,"partial/foreign target tree")
    m={};dirs={""}
    for a in x["tree"]:
        p=a["path"];need(p not in m and all(k and k not in (".","..") and "\0" not in k for k in p.split("/")),"invalid tree path")
        mode=a["mode"];oid=a["sha"];need(HEX40.fullmatch(oid) and mode in ("040000","100644","100755","120000","160000"),"invalid tree entry")
        m[p]=(mode,oid)
        if mode=="040000":dirs.add(p)
    children={p:[] for p in dirs}
    for p,(mode,oid) in m.items():
        parent,_,name=p.rpartition("/");need(parent in dirs,"orphan tree entry")
        children[parent].append((name,mode,oid))
    for d in dirs:
        raw=b"".join((mode.lstrip("0")+" ").encode()+name.encode("utf8")+b"\0"+bytes.fromhex(oid) for name,mode,oid in sorted(children[d],key=lambda r:r[0].encode("utf8")+(b"/" if r[1]=="040000" else b"")))
        need(hashlib.sha1(b"tree "+str(len(raw)).encode()+b"\0"+raw).hexdigest()==(TARGET_TREE if not d else m[d][1]),"target tree object hash mismatch")
    need(len(PINS)==42 and all(m.get(p)==("100644",oid) for p,oid in PINS.items()),"wrong exact 42 target blob pins")
def verify_own_scope():
    e=os.environ
    need(HEX40.fullmatch(TARGET) and HEX40.fullmatch(COORD_PARENT) and COORD_BRANCH.startswith("test/refactor-current-parity-dispatch-") and WORKFLOW_ID>0 and len(PINS)==42,"unreviewed coordinator placeholder")
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(RID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER),"foreign hosted route")
    need(e.get("GITHUB_EVENT_NAME")=="push" and e.get("GITHUB_REF")=="refs/heads/"+COORD_BRANCH and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_JOB")=="dispatch" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("RUNNER_ENVIRONMENT")=="github-hosted","wrong exact coordinator environment")
    head=rev("rev-parse","HEAD");need(head==e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA") and e.get("GITHUB_WORKFLOW_REF")==REPO+"/"+COORD_WF+"@refs/heads/"+COORD_BRANCH,"wrong coordinator checkout/workflow")
    event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text());need(event["repository"]["id"]==RID and event["repository"]["owner"]["id"]==OWNER and event["ref"]=="refs/heads/"+COORD_BRANCH and event["before"]=="0"*40 and event["after"]==head and event.get("created") is True and not event.get("forced",False) and not event.get("deleted",False),"not one exact newly created coordinator ref")
    need(rev("show","-s","--format=%P",head)==COORD_PARENT,"wrong exact coordinator sole parent")
    paths=set(git("diff","--name-only","--no-renames","-z",COORD_PARENT,head).decode().split("\0"))-{""}
    need(paths=={SELF,COORD_WF},"foreign coordinator source change")
    need(not git("status","--porcelain","--untracked-files=all").strip(),"dirty coordinator")
    for path in paths:
        p=ROOT/path; b=git("show",head+":"+path);need(p.is_file() and not p.is_symlink() and p.read_bytes()==b,"wrong coordinator file bytes")
        need(rev("ls-tree",head,"--",path).startswith("100644 blob ") and not git("ls-tree",COORD_PARENT,"--",path),"wrong coordinator source mode or not new path")
    wb=(ROOT/COORD_WF).read_bytes(); selfsha=sha((ROOT/SELF).read_bytes()).encode()
    need(wb.count(selfsha)==1 and sha(wb.replace(selfsha,b"__EXACT_COORDINATOR_SCRIPT_SHA256__"))==COORD_WF_NORMALIZED_SHA,"wrong exact normalized coordinator workflow source")
def run():
    verify_own_scope()
    repo=call("/repos/"+REPO);need(repo["id"]==RID and repo["owner"]["id"]==OWNER and repo["full_name"]==REPO,"wrong canonical repo")
    need(branch(DEV.removeprefix("refs/heads/"))==BASE and branch(TARGET_BRANCH)==TARGET,"development/isolated ref changed")
    raw_commit(PRIOR,PRIOR_TREE,[BASE]);raw_commit(TARGET,TARGET_TREE,[PRIOR]);exact_tree()
    d=get("compare/"+BASE+"..."+TARGET)
    need(d["status"]=="ahead" and d["ahead_by"]==2 and d["behind_by"]==0 and d["total_commits"]==2 and d["merge_base_commit"]["sha"]==BASE and {f["filename"] for f in d["files"]}==set(PINS) and len(d["files"])==42,"wrong complete source compare")
    w=get("actions/workflows/e2e-regression.yml")
    need(w["id"]==WORKFLOW_ID and w["path"]==WORKFLOW and w["state"]=="active","wrong active canonical dispatch workflow")
    inert_prior();corrective_runs()
    # Recheck immediately before one irreversible request; no retry on failure.
    need(branch(DEV.removeprefix("refs/heads/"))==BASE and branch(TARGET_BRANCH)==TARGET,"last target ref changed")
    corrective_runs()
    call("/repos/"+REPO+"/actions/workflows/e2e-regression.yml/dispatches","POST",{"ref":TARGET_BRANCH,"inputs":{"profile":"refactor-baseline","expected_source":TARGET,"expected_tree":TARGET_TREE}})
    print(json.dumps({"dispatchAccepted":True,"candidate":TARGET,"tree":TARGET_TREE,"branch":TARGET_BRANCH,"scope":"source-only C/R/static; not completed or admitted"}))
if __name__=="__main__":run()
