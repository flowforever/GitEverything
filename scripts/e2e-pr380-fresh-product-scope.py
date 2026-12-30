"""Exact #380 fresh product source gate. No test/build/launch or old receipt admission."""
import hashlib,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER=1191872; PR=380
BRANCH="fix/mr-close-reopen-selection-retention"
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c"
PRIOR="0d162e04bfd5efac0c48f8fc817c6cf3ad287dc7"
PRIOR_PARENT="d17e257d801f962f744980d93ff6f7e3594ac07d"
PRIOR_SOURCE="205ce9e2418554a6a86d32fe0d7e76a58ab5a90a"
PRIOR_TREE="db11d773ea5e78a320d0027f84140ae9a2a11ea1"
PRODUCT_FIX_TREE="0145f2598e7d4ed070bbf3323fba34459c7ed897"
PRODUCT_DIRECT={
 "src/features/pulls/RemotePrView.tsx":"feb615588d5d92d52a949007ca775e6a13085f0e",
 "src/features/repository/RepositoryView.tsx":"bdf62ec3638a4f7bfebff330121bc77a16847e10",
 "src/features/review-windows/DetachedReviewWindow.tsx":"f82685a4d2a155b6cd37f32a7a023026336f1a65",
 "src/test/mr-refresh-retained-comparison.test.tsx":"737a8cdbe1fcd215052a3352cb32d789eee49152"}
PRODUCT={
 "changelog.d/fixed-review-window-reopen-selection.md":"92aac58a332f6ab7c2a2a28a5bb6c09d49d0ebad",
 "scripts/pr-section-pick.test.mjs":"4b1225b5d0fc1087588936f1ca2092946033cd03",
 "src/features/pulls/RemotePrViewParts.tsx":"b065ab31e567a65ee8ae3bc8bdccdb424753edea",
 "src/features/review-windows/closed-selection.ts":"ad6a1d2de88cd7472bd7f5a9e214983c204058f2",
 "src/lib/i18n/zh-CN.ts":"bd1b134c46d2aabebd9aa79a7fa34c82a1abc5b0",
 "src/test/review-window-handoff.test.ts":"8493daf4ae83cbf52aa92cf65e366235843a1f62",
 "test/apple-review-browser/mr-refresh/check.mjs":"00e268853b92c219fbddf5e523d1f9a07c277a11",
 "test/apple-review-browser/mr-refresh/fixture.tsx":"1f4fb66f1b82589f01f20cfc822a42c55ebe1bb8",**PRODUCT_DIRECT}
SCRIPT="scripts/e2e-pr380-fresh-product-scope.py"
TEST="scripts/e2e-pr380-fresh-product-scope.test.py"
DAILY=".github/workflows/e2e-regression.yml";FRONT=".github/workflows/frontend.yml"
PRODUCER="scripts/e2e-native-linux-product-retention.py"
PRODUCER_TEST="scripts/e2e-native-linux-product-retention.test.py"
TARGET="scripts/e2e-pr380-fresh-native-target.py";TARGET_TEST="scripts/e2e-pr380-fresh-native-target.test.py"
DIRECT=set(PRODUCT_DIRECT)|{SCRIPT,TEST,DAILY,FRONT,PRODUCER,PRODUCER_TEST,TARGET,TARGET_TEST}
PINS={TEST:"0cf48564a1cf364096a7d61710ac260eaadf9688783c10e82d2e5a580164d2db",PRODUCER_TEST:"9d1df63bccd97d207727292dc4cde521458cea718839e828afcdb816a8708b76",TARGET:"69bdbae9ece005e60b4c008d812018f69721ebb942df9d9cb8cd902f6f132ba4",TARGET_TEST:"99c0c8f3e30bc8e1cffdd9264d631e38baae471cf00170da3a6618cf8e148c79"}
DAILY_NORMALIZED="7021c282c1455306a353f43d990159d810a93b220cfc71f6bdcb437fb20209ce"
FRONT_NORMALIZED="4cced072671f3474a8e1e6155bb60351c44ad8975194b72a2e7b0185ee05a361"
PRODUCER_NORMALIZED="2b9cf99952954b99c34bdfc674bee835c53877daa0fbced8eccc0cd88069ce20"
OID=re.compile(r"[0-9a-f]{40}\Z"); H=re.compile(rb"[0-9a-f]{64}\Z")
def need(x,m):
    if not x:raise ValueError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*args):
    env={k:v for k,v in os.environ.items() if not k.startswith("GIT_")}
    return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*args],env=env,timeout=60)
def commit(ref):
    need(OID.fullmatch(ref) is not None,"invalid exact commit id")
    h=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    t=[x[5:].decode("ascii") for x in h if x.startswith(b"tree ")]
    p=[x[7:].decode("ascii") for x in h if x.startswith(b"parent ")]
    need(git("cat-file","-t",ref).strip()==b"commit" and len(t)==1 and all(OID.fullmatch(x) for x in t+p),"invalid raw commit headers")
    return (ref,t[0],p)
def entries(ref):
    out={}
    for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
        meta,path=row.split(b"\t",1);mode,kind,oid=meta.decode("ascii").split();p=path.decode("utf8")
        need(mode in ("100644","100755","120000","160000") and kind in ("blob","commit") and OID.fullmatch(oid) and p not in out,"invalid tree row")
        out[p]=(mode,oid)
    return out
def tree_hash(rows):
    root={}
    for p,(mode,oid) in rows.items():
        cur=root;parts=p.split("/")
        for comp in parts[:-1]:cur=cur.setdefault(comp,{})
        cur[parts[-1]]=(mode,oid)
    def rec(d):
        values=[]
        for name,x in d.items():
            mode,oid=("40000",rec(x)) if isinstance(x,dict) else x
            values.append((name.encode()+ (b"/" if mode=="40000" else b""),mode.encode()+b" "+name.encode()+b"\0"+bytes.fromhex(oid)))
        raw=b"".join(v for _,v in sorted(values))
        return hashlib.sha1(b"tree "+str(len(raw)).encode()+b"\0"+raw).hexdigest()
    return rec(root)
def normal(raw,pins):
    for value,marker in pins:
        need(H.fullmatch(value) is not None and raw.count(value)==1,"wrong reciprocal control occurrence")
        raw=raw.replace(value,marker)
    return sha(raw)
def source_event(event,e,producer=False):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER) and e.get("GITHUB_HEAD_REF")==BRANCH and e.get("GITHUB_BASE_REF")=="master" and e.get("GITHUB_REF")==f"refs/pull/{PR}/merge" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact fresh product identity")
    p=event["pull_request"];r=event["repository"]
    need(event["number"]==p["number"]==PR and r["id"]==REPO_ID and r["full_name"]==REPO and r["owner"]["id"]==OWNER and p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and p["head"]["repo"]["full_name"]==p["base"]["repo"]["full_name"]==REPO and p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER and p["head"]["ref"]==BRANCH and p["base"]["ref"]=="master" and p["base"]["sha"]==BASE,"wrong exact PR event")
    job=e.get("GITHUB_JOB")
    if producer:
        need(job=="native-linux" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GE_FRESH_PRODUCT")=="true","wrong exact generated-phase native producer")
    else:
        need(job in ("successor_retention","pr380_frontend_retention"),"wrong exact fresh source gate job")
    need(not any(e.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","GLAB_TOKEN","GITLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"ambient auth/signing forbidden")
    head=p["head"]["sha"];merge=e["GITHUB_SHA"]
    need(OID.fullmatch(head) and OID.fullmatch(merge) and head!=PRIOR,"wrong exact new revision")
    return head,merge
def ensure_prior():
    try:git("cat-file","-e",PRIOR_SOURCE+"^{commit}")
    except subprocess.CalledProcessError:
        git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",PRIOR_SOURCE)
    need(commit(PRIOR)==(PRIOR,PRIOR_TREE,[PRIOR_PARENT]) and commit(PRIOR_SOURCE)==(PRIOR_SOURCE,PRIOR_TREE,[BASE,PRIOR]),"wrong immutable V6 parent source")
def exact_roster(old,after,tested,base):
    need(after==tested,"tested and head source trees differ")
    changed={p for p in old.keys()|after.keys() if old.get(p)!=after.get(p)}
    need(changed==DIRECT and len(changed)==12 and all(p in after and after[p][0]=="100644" for p in DIRECT),"wrong exact reviewed fresh direct scope")
    for p,h in PRODUCT.items():need(after.get(p)==("100644",h),"wrong reviewed original/new product bytes")
    need(tree_hash({**base,**{p:("100644",h) for p,h in PRODUCT.items()}})==PRODUCT_FIX_TREE,"wrong reviewed product-only tree")
    return changed
def check_source(event,e,producer=False):
    head,merge=source_event(event,e,producer)
    ensure_prior();h=commit(head);m=commit(merge)
    need(h[2]==[PRIOR] and m==(merge,h[1],[BASE,head]) and git("rev-parse","HEAD").decode().strip()==merge,"wrong exact one-child checkout")
    old=entries(PRIOR);need(old==entries(PRIOR_SOURCE),"different immutable parent tested tree")
    after=entries(head);changed=exact_roster(old,after,entries(merge),entries(BASE))
    need(not git("status","--porcelain","--untracked-files=all").strip(),"dirty/untracked product source")
    if not producer:
        need(not git("status","--porcelain","--ignored","--untracked-files=normal").strip(),"unexpected ignored gate checkout")
    # In the exact generated-phase producer, the caller's scope/config/seal
    # always applies the more specific held generated-directory audit.
    for p in changed:
        path=ROOT/p
        need(after[p][0]=="100644" and path.resolve(strict=True)==path and git("show",head+":"+p)==path.read_bytes(),"wrong checked out exact fresh path")
    for p,v in PINS.items():
        need(re.fullmatch(r"[0-9a-f]{64}",v) and sha((ROOT/p).read_bytes())==v,"wrong exact guard control")
    own=sha((ROOT/SCRIPT).read_bytes()).encode();prod=sha((ROOT/PRODUCER).read_bytes()).encode()
    need(normal((ROOT/DAILY).read_bytes(),[(own,b"__FRESH_GUARD_SHA__"),(prod,b"__HELPER_SHA__")])==DAILY_NORMALIZED,"wrong exact fresh Daily workflow")
    need(normal((ROOT/FRONT).read_bytes(),[(own,b"__FRESH_GUARD_SHA__")])==FRONT_NORMALIZED,"wrong exact fresh frontend workflow")
    raw=(ROOT/PRODUCER).read_bytes();match=re.findall(rb'(?m)^WORKFLOW_NORMALIZED_SHA="([0-9a-f]{64})"$',raw)
    need(len(match)==1 and normal(raw,[(match[0],b"__WORKFLOW_NORMALIZED_SHA__")])==PRODUCER_NORMALIZED,"wrong exact fresh producer")
    result={"head":head,"source":merge,"tree":h[1],"base":BASE,"productFixTree":PRODUCT_FIX_TREE,"exactChangedPaths":sorted(changed)}
    if producer:
        need(all(e.get(k)==result[v] for k,v in (("GE_FRESH_CURRENT_HEAD","head"),("GE_FRESH_CURRENT_TREE","tree"),("GE_FRESH_CURRENT_SOURCE","source"),("GE_FRESH_CURRENT_BASE","base"))),"fresh producer does not match positive verified source")
    return result
def main():
    e=os.environ
    need(sys.argv[1:]==[],"unexpected gate command")
    event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text())
    r=check_source(event,e)
    print(json.dumps({**r,"freshProduct":True,"historicalAdmission":False,"productionRelease":False,"retainedProof":False},sort_keys=True))
    with open(e["GITHUB_OUTPUT"],"a",encoding="utf8") as f:
        for k,v in (("fresh_product","true"),("head",r["head"]),("sourceSha",r["source"]),("sourceTree",r["tree"]),("base",r["base"])):f.write(k+"="+v+"\n")
if __name__=="__main__":main()
