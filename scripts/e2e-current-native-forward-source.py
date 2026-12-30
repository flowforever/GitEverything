"""Exact source-only current retained Linux two-row guard; no artifact or launch authority."""
import hashlib,json,os,pathlib,re,stat,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"
REF="refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3"
BASE="70072f20e7290b45b2196c8e273547212b9d658d"
TREE="21eaf800770ddc2695283ce17c9cd9e896dc22cf"
PRODUCER="70072f20e7290b45b2196c8e273547212b9d658d"
PRIOR="4aa3e299fc66c97345996c164e3da76a0cc40117"
MANIFEST="scripts/current-native-forward/control.json"
SELF="scripts/e2e-current-native-forward-source.py"
WORKFLOW=".github/workflows/e2e-regression.yml"
CONTROL_SHA="262561c5f9663963cd26cd5410f771ca03c6807c474e4ea79b0bd7e776cf32cf"
WORKFLOW_NORMALIZED_SHA="2cb606d7fa40486cf7ce9200e78444edd1932a69cef9eaa8686276f385223a3d"
ROWS={"repo-dock":("app-window-handoff","dock"),"app008":("current-app008",None)}
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*a):return subprocess.check_output(["/usr/bin/git","-C",str(ROOT),*a],timeout=60)
def validate_event(e,event):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64","wrong exact hosted runner")
    need(e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_REF")==REF and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GE_CURRENT_FORWARD_PROFILE")=="refactor-baseline","wrong exact manual two-row scope")
    repo=event.get("repository",{})
    need(repo.get("id")==1460836179 and repo.get("owner",{}).get("id")==1191872 and repo.get("full_name")==REPO and event.get("ref")==REF and event.get("inputs")=={"profile":"refactor-baseline"},"wrong exact manual event payload")
    row=e.get("GE_CURRENT_FORWARD_ROW")
    if row is None:need(e.get("GITHUB_JOB")=="scope" and e.get("GE_NATIVE_SCENARIO") is None and e.get("GE_CURRENT_NATIVE_RETURN_MODE") is None,"scope job carried native row")
    else:need(e.get("GITHUB_JOB")=="native" and row in ROWS and (e.get("GE_NATIVE_SCENARIO"),e.get("GE_CURRENT_NATIVE_RETURN_MODE"))==ROWS[row],"wrong exact row/scenario/return mode")
    return row
def commit(ref):
    need(git("cat-file","-t",ref).strip()==b"commit","wrong exact source object")
    raw=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
    trees=[x[5:].decode("ascii") for x in raw if x.startswith(b"tree ")]
    parents=[x[7:].decode("ascii") for x in raw if x.startswith(b"parent ")]
    need(len(trees)==1,"wrong source tree")
    return trees[0],parents
def entry(ref,path):
    raw=git("ls-tree",ref,"--",path).decode("utf-8").rstrip("\n")
    head,sep,name=raw.partition("\t");need(sep and name==path,"wrong exact tree path")
    row=head.split(" ");need(len(row)==3 and row[1]=="blob","wrong tree object type")
    return [row[0],row[2]]
def verify_delta(actual,expected):need(actual==expected,"unreviewed test delta/product path or missing control")
def held_source(path,max_size):
    p=ROOT/path;need(p.resolve(strict=True)==p,"unsafe source path")
    fd=os.open(p,os.O_RDONLY|os.O_NOFOLLOW)
    key=lambda s:(s.st_dev,s.st_ino,s.st_mode,s.st_uid,s.st_nlink,s.st_size,s.st_ctime_ns,s.st_mtime_ns)
    try:
        a=os.fstat(fd);need(stat.S_ISREG(a.st_mode) and 0<a.st_size<=max_size,"wrong bounded source file")
        with os.fdopen(fd,"rb",closefd=False) as f:b=f.read(a.st_size+1)
        need(len(b)==a.st_size and key(a)==key(os.fstat(fd))==key(p.lstat()),"source changed while reading")
    finally:os.close(fd)
    return b
def scope(e=os.environ):
    event_path=pathlib.Path(e["GITHUB_EVENT_PATH"]);need(event_path.is_file() and event_path.stat().st_size<=2*1024*1024,"wrong bounded event file")
    row=validate_event(e,json.loads(event_path.read_bytes()))
    need(ROOT==pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(strict=True),"wrong exact workspace")
    head=git("rev-parse","HEAD").decode().strip();need(re.fullmatch(r"[a-f0-9]{40}",head) and head==e.get("GITHUB_SHA"),"wrong live source head")
    tree,parents=commit(head);need(parents==[BASE],"wrong sole reviewed product parent")
    need(commit(BASE)[0]==TREE and commit(PRODUCER)==(TREE,["e8bbc5c983421d96f52da8076fc903ea77e4402c","47b85579cc170c0932b02409cdd92df1eb5ddd08"]),"wrong immutable existing product/source tree")
    need(not git("status","--porcelain","--untracked-files=all"),"dirty tracked/untracked test source")
    raw=held_source(MANIFEST,65536);need(sha(raw)==CONTROL_SHA,"wrong exact control manifest");m=json.loads(raw)
    need(set(m)=={"schemaVersion","base","producer","prior","changedPaths","files"} and m["schemaVersion"]==1 and m["base"]=={"sha":BASE,"tree":TREE} and m["producer"]=={"sha":PRODUCER,"tree":TREE,"parents":["e8bbc5c983421d96f52da8076fc903ea77e4402c","47b85579cc170c0932b02409cdd92df1eb5ddd08"]},"wrong exact source/producer manifest")
    old=m["prior"];need(old["sha"]==PRIOR and commit(PRIOR)==(old["tree"],old["parents"]),"wrong exact prior failed source ancestry")
    for path,pin in old["files"].items():need(entry(PRIOR,path)==pin,"wrong exact prior fixture blob/mode")
    wanted=set(m["changedPaths"])|{MANIFEST,SELF,WORKFLOW}
    need(len(m["changedPaths"])==len(set(m["changedPaths"])) and set(m["changedPaths"])<=set(m["files"]),"wrong control changed path roster")
    actual=set(git("diff","--name-only","--no-renames",BASE,head).decode("utf-8").splitlines())
    verify_delta(actual,wanted)
    for path,pin in m["files"].items():
        need(entry(head,path)==[pin["mode"],pin["blob"]],"wrong exact candidate test blob/mode")
        b=held_source(path,max(1,pin["size"]));need(len(b)==pin["size"] and sha(b)==pin["sha256"],"wrong exact candidate file bytes")
    for path in (MANIFEST,SELF,WORKFLOW):need(entry(head,path)[0]=="100644","wrong source special control mode")
    own=sha(held_source(SELF,65536)).encode();w=held_source(WORKFLOW,65536)
    need(w.count(own)==2 and sha(w.replace(own,b"__SOURCE_SHA__"))==WORKFLOW_NORMALIZED_SHA,"wrong exact normalized workflow")
    return {"sourceSha":head,"sourceTree":tree,"candidateBaseSha":BASE,"candidateBaseTree":TREE,"producerSourceSha":PRODUCER,"producerSourceTree":TREE,"producerArtifactId":18204081796,"row":row,"immutableBuildEquivalent":True,"currentBranchEquivalent":False,"producerRuntimeEquivalent":False,"masterProductEquivalent":False,"artifactAuthorization":False,"historicalAdmission":False,"productionPackage":False,"nativeLaunch":False}
if __name__=="__main__":print(json.dumps(scope(),sort_keys=True))
